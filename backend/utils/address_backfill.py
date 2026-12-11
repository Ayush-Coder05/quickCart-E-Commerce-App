import argparse
import asyncio
import json
from collections import defaultdict
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException

from utils.inventory import (
    Inventory, InventoryWrite, allocation_record, change_inventory, insert_document, inventory_snapshot,
    stock_value, update_document,
)
from utils.inventory_locations import (
    ADDRESS_FIELDS, address_reference, first_text, inline_address, location_state, normalized_address,
    postal_code, street_address,
)
from utils.product_photos import PUBLIC_PRODUCT_FIELDS


async def plan_backfill(db, inventory: Inventory) -> InventoryWrite:
    addresses = await db.addresses.find({"active": {"$ne": False}}, ADDRESS_FIELDS).sort("_id", 1).to_list(length=None)
    targets = {}
    physical_addresses = set()
    for address in addresses:
        key = (location_state(address), first_text(address, "city").casefold(),
               normalized_address(street_address(address)), postal_code(address))
        if not all(key[:3]) or key in physical_addresses:
            continue
        physical_addresses.add(key)
        address_id = str(address["_id"])
        targets[address_id] = {**address, "id": address_id, "addressId": address.get("id") or address_id}

    pools = defaultdict(list)
    masters = {}
    for key, master in inventory.products.items():
        if inventory.master_ids[key] != key:
            continue
        for address_id, target in targets.items():
            try:
                source = inventory.select_location(master, target)
            except HTTPException as error:
                if error.status_code != 409:
                    raise
                continue
            if (inventory.can_sell(source) and not address_reference(source)
                    and not street_address(inline_address(source))):
                source_id = str(source["_id"])
                pools[source_id].append(address_id)
                masters[source_id] = master

    writes = []
    backup = []
    added = []
    proposed = dict(inventory.products)
    for source_id, address_ids in pools.items():
        source = inventory.products[source_id]
        master = masters[source_id]
        share = stock_value(source) // (len(address_ids) + 1)
        if not share:
            continue
        remaining = stock_value(source) - share * len(address_ids)
        was_standalone = source_id == str(master["_id"])
        if was_standalone:
            open_order = await db.orders.find_one({
                "status": {"$in": ["pending", "confirmed", "preparing", "packed", "outForDelivery"]},
                "inventoryDeductions.locationId": source["_id"],
            }, {"_id": 1})
            if open_order:
                continue
            values = {"addressAllocationMaster": True}
        else:
            values = {"stock": remaining}
        records = [allocation_record(source, master, share, address_id) for address_id in address_ids]
        if was_standalone:
            records.append(allocation_record(source, master, remaining))
        writes.append(update_document("products", source["_id"], values))
        proposed[source_id] = {**source, **values}
        for record in records:
            record_id = str(record["_id"])
            if record_id in proposed:
                raise HTTPException(409, "An address allocation ID is already in use.")
            proposed[record_id] = record
            writes.append(insert_document("products", record))
        added.extend((str(master["_id"]), address_id, str(record["_id"]))
                     for address_id, record in zip(address_ids, records))
        backup.append({
            "sourceId": source["_id"], "stock": stock_value(source), "wasStandalone": was_standalone,
            "insertedIds": [record["_id"] for record in records],
        })

    current = Inventory(list(proposed.values()), {**inventory.addresses, **targets})
    master_ids = {master_id for master_id, _, _ in added}
    for master_id, address_id, record_id in added:
        master = current.products[master_id]
        record = current.select_location(master, targets[address_id])
        if str(record["_id"]) != record_id or not current.can_sell(record):
            raise HTTPException(409, "The proposed addresses would change delivery coverage.")
    for master_id in master_ids:
        before = inventory.summary(inventory.products[master_id])
        after = current.summary(current.products[master_id])
        was_standalone = not before["isAllocationMaster"]
        allocated_before = before["totalStock"] if was_standalone else before["allocatedStock"]
        if before["totalStock"] != after["totalStock"] or allocated_before != after["allocatedStock"]:
            raise HTTPException(409, "The proposed addresses would change total or allocated stock.")

    backup_id = uuid4().hex if writes else None
    if backup_id:
        writes.insert(0, insert_document("inventoryCorrectionBackups", {
            "_id": backup_id, "kind": "deliveryAddressBackfill", "createdAt": datetime.now(timezone.utc),
            "sources": backup,
        }))
    return InventoryWrite(writes, {
        "products": len(master_ids), "addresses": len({address_id for _, address_id, _ in added}),
        "allocations": len(added), "backupId": backup_id,
    })


async def backfill_delivery_addresses(db, *, apply: bool) -> dict:
    if apply:
        async def plan(inventory):
            return await plan_backfill(db, inventory)

        return await change_inventory(db, plan, prefer_transaction=True, fields=PUBLIC_PRODUCT_FIELDS)

    _, inventory = await inventory_snapshot(db, fields=PUBLIC_PRODUCT_FIELDS)
    result = (await plan_backfill(db, inventory)).result
    return {**result, "backupId": None}


def main():
    from config.database import db

    parser = argparse.ArgumentParser(description="Allocate inventory to saved addresses already served by the catalog.")
    parser.add_argument("--apply", action="store_true", help="Save the allocations and inventory backup to MongoDB.")
    args = parser.parse_args()
    result = asyncio.run(backfill_delivery_addresses(db, apply=args.apply))
    print(json.dumps({"applied": args.apply, **result}))


if __name__ == "__main__":
    main()
