import re

from bson import ObjectId

from utils.product_families import identifier, seed_location_id


def first_text(row: dict, *fields: str) -> str:
    return next((value for field in fields if (value := identifier(row.get(field)))), "")


def location_state(row: dict) -> str:
    return seed_location_id(first_text(row, "stateName", "state", "stateId"))


def postal_code(row: dict) -> str:
    for field in ("postalCode", "pincode"):
        value = row.get(field)
        if type(value) is int and value > 0:
            return str(value)
        if code := identifier(value):
            return code
    area = first_text(row, "serviceArea")
    return area if re.fullmatch(r"[0-9]{6}", area) else ""


def street_address(row: dict) -> str:
    return first_text(row, "serviceAddress") or ", ".join(filter(None, (
        first_text(row, "houseFlat"), first_text(row, "streetArea"),
    )))


def normalized_address(value: str) -> str:
    return " ".join(re.findall(r"[^\W_]+", value.casefold()))


def address_reference(row: dict) -> str:
    value = first_text(row, "addressId", "address")
    return "" if value.casefold() == "all" else value


def inline_address(row: dict) -> dict:
    for field in ("serviceAddress", "deliveryAddress", "address"):
        value = row.get(field)
        if isinstance(value, dict):
            return {**row, **value}
    return row


ADDRESS_FIELDS = {
    key: 1 for key in ("id", "state", "stateId", "stateName", "city", "cityId", "houseFlat", "streetArea", "landmark",
                       "serviceAddress", "postalCode", "pincode", "active")
}


async def linked_addresses(db, rows) -> dict[str, dict]:
    references = {ref for row in rows if (ref := address_reference(row))}
    if not references:
        return {}
    object_ids = [ObjectId(ref) for ref in references if ObjectId.is_valid(ref)]
    addresses = await db.addresses.find({"$or": [
        {"_id": {"$in": [*references, *object_ids]}}, {"id": {"$in": list(references)}},
    ]}, ADDRESS_FIELDS).to_list(length=None)
    aliases = {str(address["id"]): address for address in addresses if address.get("id")}
    aliases.update((str(address["_id"]), address) for address in addresses)
    return aliases


def allocation_keys(row: dict, addresses: dict[str, dict]) -> set[tuple]:
    reference = address_reference(row)
    address = addresses.get(reference)
    keys = {("id", (str(address["_id"]) if address else reference).casefold())} if reference else set()
    source = address or inline_address(row)
    state = location_state(source) or location_state(row)
    city = first_text(source, "city", "serviceCity", "cityId").casefold()
    if street := normalized_address(street_address(source)):
        keys.add(("street", state, city, street, postal_code(source)))
    if not keys:
        area = first_text(row, "serviceAreaId", "serviceArea").casefold()
        keys.add(("area", state, "" if city == "all" else city,
                  postal_code(row) if area in {"", "all"} else area))
    return keys
