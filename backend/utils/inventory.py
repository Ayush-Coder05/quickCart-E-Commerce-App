from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from bson import ObjectId
from fastapi import HTTPException
from pymongo.write_concern import WriteConcern

from utils.inventory_locations import (
    allocation_keys, inline_address, linked_addresses, location_state, normalized_address,
    postal_code, street_address,
)
from utils.product_families import (
    PRODUCT_FAMILY_FIELDS, global_product_keys, identifier, is_all_locations, is_allocation_master, product_family,
)

INSUFFICIENT_STOCK = "Insufficient stock! The total allocated stock cannot exceed the global stock."
INVENTORY_ID = "catalogue"
DURABLE_WRITE = WriteConcern(w="majority", j=True)
ACTIVE_PRODUCTS = {"inventoryDeleted": {"$ne": True}}
DUPLICATE_ALLOCATION = "More than one stock allocation uses the same location for this product."
SHARED_PRODUCT_FIELDS = ("title", "name", "description", "categoryId", "categoryName", "emoji")
INVENTORY_FIELDS = {**PRODUCT_FAMILY_FIELDS, **dict.fromkeys(SHARED_PRODUCT_FIELDS, 1),
                    "stock": 1, "availability": 1, "price": 1, "priceOverride": 1, "allocationSourceId": 1}


def validate_stock(value: Any) -> int:
    if type(value) is not int or not 0 <= value <= 2_147_483_647:
        raise HTTPException(422, "Stock must be a non-negative whole number.")
    return value


def stock_value(product: dict) -> int:
    value = product.get("stock", 0)
    return int(value) if is_whole_stock(value) else 0


def is_whole_stock(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def enabled_for_sale(product: dict) -> bool:
    return (product.get("availability") or "available") == "available"


def location_rank(product: dict, address: dict, *, allow_unspecified_area=False) -> int | None:
    state, selected_state = location_state(product), location_state(address)
    if state not in {"", "all"} and state != selected_state:
        return None
    rank = 1 if state not in {"", "all"} else 0
    for fields, target_fields, weight in (
        (("cityId", "city", "serviceCity"), ("cityId", "city", "serviceCity"), 2),
        (("serviceAreaId", "serviceArea"), ("serviceAreaId", "serviceArea", "streetArea", "postalCode", "pincode"), 4),
        (("addressId", "address"), ("id", "_id", "addressId", "address"), 8),
    ):
        expected = next((identifier(product.get(field)) for field in fields if identifier(product.get(field))), "")
        if not expected or expected.casefold() == "all":
            continue
        actual = {identifier(address.get(field)).casefold() for field in target_fields} - {""}
        if weight == 4 and (pin := postal_code(address)):
            actual.add(pin.casefold())
        if not actual and allow_unspecified_area:
            continue
        if expected.casefold() not in actual:
            return None
        rank += weight
    physical = inline_address(product)
    if pin := postal_code(physical):
        actual_pin = postal_code(address)
        if actual_pin or not allow_unspecified_area:
            if actual_pin != pin:
                return None
            rank |= 4
    if street := normalized_address(street_address(physical)):
        actual_street = normalized_address(street_address(address))
        if actual_street or not allow_unspecified_area:
            if street != actual_street:
                return None
            rank |= 8
    return rank


class Inventory:
    def __init__(self, products: list[dict], addresses: dict[str, dict] | None = None):
        self.products = {str(product["_id"]): product for product in products}
        self.addresses = addresses or {}
        self.by_id = defaultdict(list)
        masters = defaultdict(list)
        for product in products:
            if product.get("id"):
                self.by_id[str(product["id"])].append(product)
            if is_allocation_master(product):
                for key in global_product_keys(product):
                    masters[key].append(product)

        self.master_ids = {}
        self.locations = defaultdict(list)
        self.address_allocations = defaultdict(list)
        for product in products:
            key = str(product["_id"])
            family = product_family(product)
            matches = masters.get(family, [])
            if is_allocation_master(product):
                master = key if all(len(masters[alias]) == 1 for alias in global_product_keys(product)) else None
            elif len(matches) == 1:
                master = str(matches[0]["_id"])
            elif matches or any(product.get(field) for field in ("parentProductId", "productId", "sku")):
                master = None
            else:
                # Unlinked catalogue products own their inventory at their one location.
                master = key
            self.master_ids[key] = master
            if master and master != key:
                self.locations[master].append(product)
                if source := product.get("allocationSourceId"):
                    self.address_allocations[source].append(product)

        self.allocated = {
            master: sum(stock_value(product) for product in locations)
            for master, locations in self.locations.items()
        }
        self.duplicate_masters = set()
        for master, locations in self.locations.items():
            seen = set()
            for location in locations:
                keys = allocation_keys(location, self.addresses)
                if seen & keys:
                    self.duplicate_masters.add(master)
                    break
                seen.update(keys)

    def find(self, product_id: str) -> dict | None:
        matches = self.by_id.get(product_id, [])
        if product_id in self.products:
            return self.products[product_id]
        if len(matches) > 1:
            raise HTTPException(409, "More than one product uses this catalogue ID.")
        return matches[0] if matches else None

    def summary(self, product: dict) -> dict:
        key = str(product["_id"])
        master = self.master_ids[key]
        total = stock_value(self.products[master]) if master else None
        allocated = self.allocated.get(master, 0)
        issue = None
        if master is None:
            issue = "Master inventory is missing or ambiguous."
        elif any(
            not is_whole_stock(row.get("stock", 0)) or stock_value(row) < 0
            for row in (product, self.products[master], *self.locations[master])
        ):
            issue = "Inventory contains an invalid stock count."
        elif allocated > total:
            issue = INSUFFICIENT_STOCK
        elif master in self.duplicate_masters:
            issue = DUPLICATE_ALLOCATION
        return {
            "masterId": master, "isMaster": key == master, "isGlobal": is_all_locations(product),
            "isAllocationMaster": is_allocation_master(product),
            "totalStock": total, "allocatedStock": allocated,
            "unallocatedStock": None if total is None else total - allocated,
            "needsCorrection": issue is not None, "issue": issue,
        }

    def can_sell(self, product: dict) -> bool:
        master = self.products.get(self.master_ids[str(product["_id"])])
        return (master is not None and enabled_for_sale(master) and enabled_for_sale(product)
                and stock_value(product) > 0 and not self.summary(product)["needsCorrection"])

    def display(self, rows: list[dict], state: str | None = None) -> None:
        selected = {"state": state} if state and location_state({"state": state}) != "all" else None
        for row in rows:
            product = self.products.get(str(row["_id"]))
            if not product:
                continue
            row["stock"] = stock_value(product)
            row["inventory"] = self.summary(product)
            row["configuredAvailability"] = product.get("availability") or "available"
            candidates = [product]
            local_master = product.get("addressAllocationMaster") is True
            address_allocations = self.address_allocations.get(str(product["_id"]), [])
            if local_master:
                candidates = self.locations[str(product["_id"])]
            elif address_allocations:
                candidates.extend(address_allocations)
            if selected:
                if is_all_locations(product):
                    candidates = self.locations[str(product["_id"])]
                candidates = [item for item in candidates if location_rank(item, selected, allow_unspecified_area=True) is not None]
            enabled = enabled_for_sale(product)
            row["availableStock"] = sum(stock_value(item) for item in candidates if self.can_sell(item)) if enabled else 0
            if not enabled or not is_whole_stock(product.get("stock", 0)) or row["stock"] < 0:
                row["availability"] = "unavailable"
            elif local_master or address_allocations or (selected and is_all_locations(product)):
                enabled_locations = [item for item in candidates if enabled_for_sale(item)]
                if candidates and not enabled_locations:
                    row["availability"] = "unavailable"
                else:
                    row["availability"] = "available" if any(stock_value(item) > 0 for item in enabled_locations) else "out_of_stock"
            elif not candidates:
                row["availability"] = "unavailable"
            else:
                row["availability"] = "available" if row["stock"] > 0 else "out_of_stock"

    def validate_allocation(self, product: dict, proposed: int) -> None:
        key = str(product["_id"])
        master = self.master_ids[key]
        original = stock_value(product)
        if master is None:
            if proposed > original:
                raise HTTPException(409, "Select an All product as the master before allocating stock.")
            return
        allocated = self.allocated.get(master, 0)
        total = stock_value(self.products[master])
        if key == master and proposed < allocated:
            raise HTTPException(409, INSUFFICIENT_STOCK)
        if key != master and proposed > original and allocated - original + proposed > total:
            raise HTTPException(409, INSUFFICIENT_STOCK)

    def select_location(self, product: dict, address: dict) -> dict:
        key = str(product["_id"])
        master = self.master_ids[key]
        master_product = self.products.get(master)
        candidates = self.locations[master] if master_product and is_allocation_master(master_product) else [product]
        if master_product and master_product.get("addressAllocationMaster") and location_rank(master_product, address) is None:
            candidates = []
        matching = [
            (rank, str(candidate["_id"]) == key, candidate)
            for candidate in candidates
            if (rank := location_rank(candidate, address)) is not None
        ]
        if not matching:
            raise HTTPException(409, f"No stock is allocated to your delivery location for {product.get('title') or 'this item'}.")
        matching.sort(key=lambda choice: choice[:2], reverse=True)
        if len(matching) > 1 and matching[0][:2] == matching[1][:2]:
            raise HTTPException(409, "More than one stock allocation matches your delivery location.")
        return matching[0][2]


@dataclass
class InventoryWrite:
    writes: list[dict]
    result: Any


def update_document(collection: str, document_id: Any, values: dict) -> dict:
    return {"collection": collection, "id": document_id, "set": values}


def insert_document(collection: str, document: dict) -> dict:
    return {"collection": collection, "id": document["_id"], "insert": document}


def allocation_record(source: dict, master: dict, stock: int, address_id: str = "") -> dict:
    document_id = ObjectId()
    record = dict(source)
    for field in ("inventoryRevision", "addressAllocationMaster", "productId", "sku"):
        record.pop(field, None)
    record.update(
        _id=document_id, id=f"allocation_{document_id}", parentProductId=master.get("id") or str(master["_id"]),
        stock=stock, allocationOnly=True,
    )
    if address_id:
        record["addressId"] = address_id
        record["allocationSourceId"] = str(source.get("allocationSourceId") or source["_id"])
    return record


async def settle_inventory(db) -> dict:
    # The pending write is the atomic commit record. Absolute values and per-document
    # revisions let any worker finish projecting it after a crash without replaying deductions.
    db = db.with_options(write_concern=DURABLE_WRITE)
    while True:
        state = await db.inventoryControl.find_one({"_id": INVENTORY_ID})
        if state is None:
            return {"revision": 0}
        if "pending" not in state:
            return state
        revision = state["revision"]
        await apply_inventory_writes(db, state["pending"], revision)
        await db.inventoryControl.update_one(
            {"_id": INVENTORY_ID, "revision": revision}, {"$unset": {"pending": ""}},
        )


async def apply_inventory_writes(db, writes: list[dict], revision: int, session=None) -> None:
    for write in writes:
        collection = db[write["collection"]]
        if "insert" in write:
            await collection.update_one(
                {"_id": write["id"]}, {"$setOnInsert": {**write["insert"], "inventoryRevision": revision}},
                upsert=True, session=session,
            )
        else:
            await collection.update_one(
                {"_id": write["id"], "$or": [
                    {"inventoryRevision": {"$lt": revision}}, {"inventoryRevision": {"$exists": False}},
                ]},
                {"$set": {**write["set"], "inventoryRevision": revision}}, session=session,
            )


async def commit_inventory(db, revision: int, writes: list[dict], transactional: bool) -> bool:
    current = {"_id": INVENTORY_ID, "revision": revision, "pending": {"$exists": False}}
    if transactional:
        async def commit(session):
            committed = await db.inventoryControl.update_one(current, {"$inc": {"revision": 1}}, session=session)
            if committed.matched_count:
                await apply_inventory_writes(db, writes, revision + 1, session)
            return bool(committed.matched_count)

        async with await db.client.start_session() as session:
            return await session.with_transaction(commit, write_concern=DURABLE_WRITE)

    committed = await db.inventoryControl.update_one(
        current, {"$inc": {"revision": 1}, "$set": {"pending": writes}},
    )
    if committed.matched_count:
        await settle_inventory(db)
    return bool(committed.matched_count)


async def load_inventory(db, fields=INVENTORY_FIELDS) -> Inventory:
    products = await db.products.find(ACTIVE_PRODUCTS, fields).to_list(length=None)
    return Inventory(products, await linked_addresses(db, products))


async def inventory_snapshot(db, *, fields=INVENTORY_FIELDS) -> tuple[int, Inventory]:
    for _ in range(20):
        revision = (await settle_inventory(db))["revision"]
        inventory = await load_inventory(db, fields)
        if (await settle_inventory(db))["revision"] == revision:
            return revision, inventory
    raise HTTPException(503, "Inventory is busy. Please try again.")


async def change_inventory(db, plan: Callable[[Inventory], Awaitable[InventoryWrite]], *,
                           prefer_transaction=False, fields=INVENTORY_FIELDS) -> Any:
    db = db.with_options(write_concern=DURABLE_WRITE)
    transactional = False
    if prefer_transaction:
        topology = await db.command("hello")
        transactional = bool(topology.get("setName") or topology.get("msg") == "isdbgrid")
    await db.inventoryControl.update_one(
        {"_id": INVENTORY_ID}, {"$setOnInsert": {"revision": 0}}, upsert=True,
    )
    for _ in range(20):
        revision = (await settle_inventory(db))["revision"]
        inventory = await load_inventory(db, fields)
        try:
            change = await plan(inventory)
        except HTTPException:
            if (await settle_inventory(db))["revision"] != revision:
                continue
            raise
        if not change.writes:
            if (await settle_inventory(db))["revision"] == revision:
                return change.result
            continue
        if await commit_inventory(db, revision, change.writes, transactional):
            return change.result
    raise HTTPException(503, "Inventory is busy. Please try again.")
