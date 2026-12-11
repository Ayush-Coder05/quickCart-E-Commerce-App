import base64
import binascii
from datetime import datetime, timezone
from urllib.parse import quote, urlsplit
from uuid import uuid4

from fastapi import File, Form, HTTPException, UploadFile

from utils.product_families import LOCATION_FIELDS, PRODUCT_FAMILY_FIELDS, global_product_keys, is_allocation_master, product_family

MAX_IMAGE_BYTES = 5 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif"}
PUBLIC_PRODUCT_FIELDS = {"photoData": 0}
PHOTO_SUMMARY_FIELDS = {"id": 1, "imageUrl": 1, "photoUpdatedAt": 1, "photoRevision": 1}
PHOTO_LOOKUP_FIELDS = {**PHOTO_SUMMARY_FIELDS, **PRODUCT_FAMILY_FIELDS, "photoBaseRevision": 1, "updatedAt": 1}


def validate_image_link(value: str) -> str:
    url = value.strip()
    if not url:
        return ""
    try:
        parsed = urlsplit(url)
        if (parsed.scheme in {"http", "https"} and parsed.hostname and parsed.username is None
                and not any(char.isspace() for char in url)):
            return url
    except ValueError:
        pass
    raise HTTPException(422, "Enter a valid HTTP or HTTPS image link.")


async def read_photo(
    imageUrl: str = Form(""),
    imageBase64: str | None = Form(None),
    file: UploadFile | None = File(None),
) -> tuple[str, bytes | None, str | None]:
    if imageBase64 is not None:
        if len(imageBase64) > 4 * ((MAX_IMAGE_BYTES + 2) // 3):
            raise HTTPException(422, "Choose an image up to 5 MB.")
        try:
            content = base64.b64decode(imageBase64, validate=True)
        except binascii.Error as error:
            raise HTTPException(422, "Could not decode the selected photo.") from error
        content_type = "image/jpeg"
    elif file is not None:
        content = await file.read(MAX_IMAGE_BYTES + 1)
        content_type = file.content_type
    else:
        return validate_image_link(imageUrl), None, None

    if not content or len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(422, "Choose a non-empty image up to 5 MB.")
    if content_type not in IMAGE_TYPES:
        raise HTTPException(422, "Choose a supported image file, such as JPEG, PNG, or WebP.")
    return "", content, content_type


def product_photo_fields(document_id, photo: tuple[str, bytes | None, str | None]) -> dict:
    link, content, content_type = photo
    version = uuid4().hex
    if content is None:
        return {"imageUrl": link, "photoRevision": version}
    return {
        "imageUrl": f"/api/products/{quote(str(document_id), safe='')}/photo/{version}",
        "photoRevision": version,
        "photoData": {"version": version, "contentType": content_type, "bytes": content},
    }


def photo_revision(product: dict) -> str:
    if product.get("photoRevision"):
        return product["photoRevision"]
    return f"legacy:{product['_id']}:{product['photoUpdatedAt'].isoformat()}"


def index_global_photos(products: list[dict]) -> dict[tuple[str, str], dict]:
    indexed = {}
    for product in products:
        if not isinstance(product.get("photoUpdatedAt"), datetime) or not is_allocation_master(product):
            continue
        for key in global_product_keys(product):
            previous = indexed.get(key)
            if not previous or product["photoUpdatedAt"] > previous["photoUpdatedAt"]:
                indexed[key] = product
    return indexed


async def get_global_photos(collection) -> dict[tuple[str, str], dict]:
    products = await collection.find({
        "photoUpdatedAt": {"$type": "date"},
        "$or": [{"addressAllocationMaster": True}, *(
            {field: {"$regex": r"^\s*all\s*$", "$options": "i"}} for field in LOCATION_FIELDS
        )],
    }, PHOTO_LOOKUP_FIELDS).to_list(length=None)
    return index_global_photos(products)


def apply_effective_photos(products: list[dict], global_photos: dict[tuple[str, str], dict]) -> None:
    for product in products:
        shared = global_photos.get(product_family(product))
        if not shared or shared["_id"] == product["_id"]:
            continue
        if product.get("photoBaseRevision") == photo_revision(shared):
            continue
        local_time = product.get("photoUpdatedAt")
        if not shared.get("photoRevision") and isinstance(local_time, datetime) and local_time > shared["photoUpdatedAt"]:
            continue
        product.update({
            "imageUrl": shared.get("imageUrl") or "",
            "photoUpdatedAt": shared["photoUpdatedAt"],
            "photoRevision": photo_revision(shared),
        })


def photo_summary(product: dict) -> dict:
    updated_at = product["photoUpdatedAt"]
    if updated_at.tzinfo is None:
        updated_at = updated_at.replace(tzinfo=timezone.utc)
    return {
        "id": str(product.get("id") or product["_id"]),
        "imageUrl": product.get("imageUrl") or "",
        "updatedAt": int(updated_at.timestamp() * 1000),
    }
