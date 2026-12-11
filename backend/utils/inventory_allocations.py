from utils.inventory import Inventory, stock_value
from utils.inventory_corrections import location_label
from utils.inventory_locations import address_reference, first_text, inline_address, location_state
from utils.product_families import is_allocation_master


def editable_locations(inventory: Inventory, master: dict) -> list[dict]:
    return inventory.locations.get(str(master["_id"]), []) if is_allocation_master(master) else [master]


def allocation_inventory(inventory: Inventory, master: dict) -> dict:
    locations = []
    for location in editable_locations(inventory, master):
        address = inventory.addresses.get(address_reference(location))
        source = address or inline_address(location)
        state = first_text(source, "stateName", "state") or first_text(location, "stateName", "state", "stateId")
        locations.append({
            "id": str(location["_id"]), "label": location_label(location, address),
            "state": " ".join(state.split()), "stock": stock_value(location),
            "availability": location.get("availability") or "available",
        })

    locations.sort(key=lambda location: (location["label"].casefold(), location["id"]))
    states = {}
    for location in locations:
        name = location["state"]
        key = location_state(location) or name.casefold()
        if key and key != "all":
            states.setdefault(key, name)

    return {
        "masterId": str(master["_id"]), "totalStock": stock_value(master), "locations": locations,
        "states": sorted(states.values(), key=str.casefold),
    }
