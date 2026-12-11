import re

from bson import ObjectId


LOCATION_FIELDS = ("stateName", "state", "stateId")
LOCAL_AREA_FIELDS = (
    "city", "cityId", "serviceCity", "address", "addressId", "deliveryAddress",
    "serviceArea", "serviceAreaId", "serviceAddress", "postalCode", "pincode",
)
IDENTITY_FIELDS = {"parentProductId": "id", "productId": "id", "sku": "sku"}
PRODUCT_FAMILY_FIELDS = {
    name: 1 for name in ("id", "addressAllocationMaster", *LOCATION_FIELDS, *LOCAL_AREA_FIELDS, *IDENTITY_FIELDS)
}


def identifier(value):
    if isinstance(value, (str, ObjectId)):
        return str(value).strip()
    return ""


def is_all_locations(product: dict) -> bool:
    location = next(filter(None, (identifier(product.get(field)) for field in LOCATION_FIELDS)), "")
    if location.casefold() != "all":
        return False
    for field in LOCAL_AREA_FIELDS:
        value = product.get(field)
        if value and (not isinstance(value, str) or value.strip().casefold() not in {"", "all"}):
            return False
    return True


def is_allocation_master(product: dict) -> bool:
    return is_all_locations(product) or product.get("addressAllocationMaster") is True


def seed_location_id(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", value.lower().replace("&", "and")).strip("_")


def product_family(product: dict) -> tuple[str, str] | None:
    for field, namespace in IDENTITY_FIELDS.items():
        if value := identifier(product.get(field)):
            return namespace, value

    product_id = identifier(product.get("id"))
    # Older seed records embed the common catalogue ID after their state prefix.
    for field in ("stateId", "stateName", "state"):
        location = seed_location_id(identifier(product.get(field)))
        prefix = f"p_{location}_"
        if location and product_id.startswith(prefix):
            suffix = product_id[len(prefix):]
            if re.fullmatch(r"[a-z0-9]+(?:_[a-z0-9]+)*", suffix):
                return "id", f"p_all_{suffix}"
    return None


def global_product_keys(product: dict) -> set[tuple[str, str]]:
    keys = {
        (namespace, value) for field, namespace in IDENTITY_FIELDS.items()
        if (value := identifier(product.get(field)))
    }
    keys.update(("id", value) for field in ("id", "_id") if (value := identifier(product.get(field))))
    return keys
