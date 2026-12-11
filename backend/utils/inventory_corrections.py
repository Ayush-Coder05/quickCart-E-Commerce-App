import json
from datetime import datetime, timezone
from hashlib import sha256
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException

from utils.inventory import (
    Inventory, InventoryWrite, change_inventory, insert_document, inventory_snapshot, is_whole_stock,
    stock_value, update_document,
)
from utils.inventory_locations import inline_address, postal_code, street_address
from utils.product_families import identifier, is_allocation_master

Distribution = Literal["proportional", "equal"]


def allocate_units(total: int, weights: list[int]) -> list[int]:
    weight_total = sum(weights)
    if not weight_total:
        return [0] * len(weights)
    portions = [divmod(total * weight, weight_total) for weight in weights]
    units = [whole for whole, _ in portions]
    remaining = total - sum(units)
    # Stable ordering breaks ties for equal remainders without fractional stock.
    order = sorted(range(len(weights)), key=lambda idx: -portions[idx][1])
    for idx in order[:remaining]:
        units[idx] += 1
    return units


def location_label(product: dict, address: dict | None = None) -> str:
    state = identifier(product.get("stateName") or product.get("state") or product.get("stateId"))
    city = identifier(product.get("city") or product.get("serviceCity"))
    area = identifier(product.get("serviceArea") or product.get("serviceAreaId"))
    source = address or inline_address(product)
    street = street_address(source)
    if street:
        state = identifier(source.get("stateName") or source.get("state")) or state
        city = identifier(source.get("city") or source.get("serviceCity")) or city
        pin = postal_code(source) or postal_code(product)
        parts = [state, city, street, f"PIN {pin}" if pin else ""]
    else:
        parts = [state, city, area, identifier(product.get("addressId"))]
    return " · ".join(filter(None, parts)) or "Stock location"


def correction_plan(inventory: Inventory, mode: Distribution, master_id: str | None) -> dict:
    if mode == "equal" and not master_id:
        raise HTTPException(422, "Select a master product to distribute its stock equally.")
    if master_id:
        master = inventory.find(master_id)
        if not master or not is_allocation_master(master):
            raise HTTPException(404, "Master inventory not found.")
        masters = [master]
    else:
        masters = [product for product in inventory.products.values() if is_allocation_master(product)]

    groups = []
    unrepairable = 0
    for master in sorted(masters, key=lambda row: str(row["_id"])):
        key = str(master["_id"])
        total = stock_value(master)
        locations = sorted(inventory.locations.get(key, []), key=lambda row: (location_label(row).casefold(), str(row["_id"])))
        before = [stock_value(location) for location in locations]
        needs_manual = inventory.master_ids[key] != key or key in inventory.duplicate_masters or any(
            not is_whole_stock(row.get("stock", 0)) or stock_value(row) < 0 for row in (master, *locations)
        )
        if needs_manual:
            unrepairable += 1
            continue
        if not locations or (mode == "proportional" and sum(before) <= total):
            continue

        after = allocate_units(total, before if mode == "proportional" else [1] * len(locations))
        if before == after:
            continue
        groups.append({
            "id": key,
            "name": master.get("title") or master.get("name") or master.get("id") or key,
            "totalStock": total,
            "allocatedBefore": sum(before),
            "allocatedAfter": sum(after),
            "masterAvailability": master.get("availability") or "available",
            "locations": [
                {
                    "id": str(location["_id"]), "label": location_label(location),
                    "before": old, "after": new, "configuredAvailability": location.get("availability") or "available",
                } for location, old, new in zip(locations, before, after)
            ],
        })

    return {
        "groups": groups,
        "changedLocations": sum(loc["before"] != loc["after"] for group in groups for loc in group["locations"]),
        "manualReviewCount": unrepairable,
    }


def correction_digest(plan: dict, mode: Distribution, master_id: str | None) -> str:
    return sha256(json.dumps([mode, master_id, plan], sort_keys=True).encode()).hexdigest()


async def preview_correction(db, mode: Distribution, master_id: str | None) -> dict:
    _, inventory = await inventory_snapshot(db)
    plan = correction_plan(inventory, mode, master_id)
    return {
        **plan, "mode": mode, "masterId": master_id,
        "token": f"{uuid4().hex}.{correction_digest(plan, mode, master_id)}",
    }


async def confirm_correction(db, token: str, mode: Distribution, master_id: str | None, admin_id: str) -> dict:
    backup_id, digest = token.split(".", 1)

    async def plan_write(inventory):
        existing = await db.inventoryCorrectionBackups.find_one({"_id": backup_id})
        if existing:
            if (existing["token"], existing["mode"], existing["masterId"]) != (token, mode, master_id):
                raise HTTPException(409, "This confirmation was already used. Preview the correction again.")
            return InventoryWrite([], existing["result"])

        plan = correction_plan(inventory, mode, master_id)
        if correction_digest(plan, mode, master_id) != digest:
            raise HTTPException(409, "Inventory changed. Preview the correction again before confirming.")
        result = {"correctedProducts": len(plan["groups"]), "changedLocations": plan["changedLocations"], "backupId": None}
        if not plan["groups"]:
            return InventoryWrite([], result)

        result["backupId"] = backup_id
        backup = {
            "_id": backup_id, "token": token, "mode": mode, "masterId": master_id,
            "confirmedBy": admin_id, "createdAt": datetime.now(timezone.utc),
            "inventory": plan["groups"], "result": result,
        }
        # The inventory journal persists and applies this backup before any stock updates.
        writes = [insert_document("inventoryCorrectionBackups", backup)]
        for group in plan["groups"]:
            for location in group["locations"]:
                if location["before"] != location["after"]:
                    record = inventory.products[location["id"]]
                    writes.append(update_document("products", record["_id"], {"stock": location["after"]}))
        return InventoryWrite(writes, result)

    return await change_inventory(db, plan_write)
