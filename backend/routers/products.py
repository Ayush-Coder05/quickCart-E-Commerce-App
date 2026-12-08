import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4
from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response
from pydantic import BaseModel, Field, StrictInt, ValidationError
from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

from config.database import db
from utils.product_families import global_product_keys, identifier, is_all_locations, product_family
from utils.product_photos import (
    IMAGE_TYPES, PHOTO_LOOKUP_FIELDS, PHOTO_SUMMARY_FIELDS, PUBLIC_PRODUCT_FIELDS, apply_effective_photos,
    get_global_photos, index_global_photos, photo_revision, photo_summary, product_photo_fields, read_photo,
)
from utils.inventory import (
    ACTIVE_PRODUCTS, Inventory, InventoryWrite, change_inventory, insert_document,
    inventory_snapshot, is_whole_stock, settle_inventory, stock_value, update_document, validate_stock,
)
from utils.inventory_corrections import Distribution, confirm_correction, location_label, preview_correction
from utils.security import get_current_user

router = APIRouter(prefix="/api/products", tags=["products"])
logger = logging.getLogger(__name__)


class PhotoChanges:
    def __init__(self):
        self.revision = uuid4().hex
        self.changed = asyncio.Event()

    def notify(self):
        previous = self.changed
        self.revision = uuid4().hex
        self.changed = asyncio.Event()
        previous.set()


async def photo_changes(request: Request) -> PhotoChanges:
    changes = getattr(request.app.state, "product_photo_changes", None)
    if changes is None:
        changes = request.app.state.product_photo_changes = PhotoChanges()
    return changes


class ProductCreate(BaseModel):
    id: Optional[str] = None
    parentProductId: Optional[str] = None
    productId: Optional[str] = None
    sku: Optional[str] = None
    title: str
    description: Optional[str] = ""
    price: float
    categoryId: str
    categoryName: Optional[str] = ""
    stateName: Optional[str] = ""
    stateId: Optional[str] = ""
    city: Optional[str] = ""
    serviceArea: Optional[str] = ""
    addressId: Optional[str] = ""
    tags: Optional[list] = []
    rating: Optional[float] = 4.5
    label: Optional[str] = ""
    availability: Optional[str] = "available"
    imageUrl: Optional[str] = ""
    emoji: Optional[str] = "Bag"
    stock: StrictInt = 0

@router.get("")
async def get_products(
    stateName: Optional[str] = None,
    stateId: Optional[str] = None,
    city: Optional[str] = None,
    categoryId: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 100
):
    conditions = [ACTIVE_PRODUCTS]

    if stateName:
        regex = re.compile(f"^{re.escape(stateName.strip())}$", re.IGNORECASE)
        conditions.append({
            "$or": [
                {"stateName": regex},
                {"state": regex},
                {"stateName": ""},
                {"stateName": "All"},
                {"stateName": "all"},
                {"state": "All"},
                {"state": "all"},
                {"stateName": None},
                {"stateName": {"$exists": False}}
            ]
        })
    elif stateId:
        regex = re.compile(f"^{re.escape(stateId.strip())}$", re.IGNORECASE)
        conditions.append({
            "$or": [
                {"stateId": regex},
                {"stateId": ""},
                {"stateId": "all"},
                {"stateId": None},
                {"stateId": {"$exists": False}}
            ]
        })

    if city:
        conditions.append({"city": re.compile(f"^{re.escape(city.strip())}$", re.IGNORECASE)})

    if categoryId and categoryId.lower() != "all":
        conditions.append({"categoryId": categoryId})

    if search:
        s_regex = re.compile(re.escape(search), re.IGNORECASE)
        conditions.append({
            "$or": [
                {"title": s_regex},
                {"description": s_regex},
                {"tags": s_regex},
                {"categoryName": s_regex}
            ]
        })

    query = {"$and": conditions} if conditions else {}

    cursor = db.products.find(query, PUBLIC_PRODUCT_FIELDS).limit(limit)
    products = await cursor.to_list(length=limit)

    # Fallback if state filter returned 0 products: return all products
    if len(products) == 0 and stateName:
        fb_query = dict(ACTIVE_PRODUCTS)
        if search:
            s_regex = re.compile(re.escape(search), re.IGNORECASE)
            fb_query["$or"] = [{"title": s_regex}, {"description": s_regex}]
        products = await db.products.find(fb_query, PUBLIC_PRODUCT_FIELDS).limit(limit).to_list(length=limit)

    if products:
        apply_effective_photos(products, await get_global_photos(db.products))
        _, inventory = await inventory_snapshot(db)
        inventory.display(products, stateName or stateId)
    for p in products:
        p["_id"] = str(p["_id"])
        if "id" not in p or not p["id"]:
            p["id"] = p["_id"]

    return {"success": True, "products": products}


@router.get("/photos")
async def get_product_photos(
    response: Response, since: str | None = None, stockRevision: int | None = None,
    changes: PhotoChanges = Depends(photo_changes),
):
    response.headers["Cache-Control"] = "no-store"
    state = await settle_inventory(db)
    if since == changes.revision and stockRevision == state["revision"]:
        try:
            await asyncio.wait_for(changes.changed.wait(), timeout=3)
        except asyncio.TimeoutError:
            pass
    revision = changes.revision
    state = await settle_inventory(db)
    products = await db.products.find(ACTIVE_PRODUCTS, PHOTO_LOOKUP_FIELDS).to_list(length=None)
    apply_effective_photos(products, index_global_photos(products))
    return {
        "success": True, "revision": revision, "stockRevision": state["revision"],
        "photos": [
            photo_summary(product) for product in products
            if isinstance(product.get("photoUpdatedAt"), datetime)
        ],
    }


@router.get("/{document_id}/photo/{version}")
async def get_product_photo(document_id: str, version: str):
    ids = [document_id, ObjectId(document_id)] if ObjectId.is_valid(document_id) else [document_id]
    product = await db.products.find_one(
        {"_id": {"$in": ids}, "photoData.version": version}, {"photoData": 1},
    )
    photo = product["photoData"] if product else None
    if not photo or photo.get("contentType") not in IMAGE_TYPES or not isinstance(photo.get("bytes"), bytes):
        raise HTTPException(404, "Product photo not found")
    return Response(photo["bytes"], media_type=photo["contentType"], headers={
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
    })


@router.get("/{product_id}")
async def get_product_by_id(product_id: str, stateName: str | None = None):
    query = {"id": product_id}
    if ObjectId.is_valid(product_id):
        query = {"$or": [{"id": product_id}, {"_id": ObjectId(product_id)}]}

    product = await db.products.find_one({**query, **ACTIVE_PRODUCTS}, PUBLIC_PRODUCT_FIELDS)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    apply_effective_photos([product], await get_global_photos(db.products))
    _, inventory = await inventory_snapshot(db)
    inventory.display([product], stateName)
    product["_id"] = str(product["_id"])
    if "id" not in product:
        product["id"] = product["_id"]
    return {"success": True, "product": product}

async def require_product_admin(user: dict = Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(403, "Admin access required")
    return user


class CorrectionConfirmation(BaseModel):
    token: str = Field(pattern=r"^[0-9a-f]{32}\.[0-9a-f]{64}$")
    mode: Distribution
    masterId: str | None = None


@router.get("/inventory-corrections/preview", dependencies=[Depends(require_product_admin)])
async def preview_inventory_correction(mode: Distribution = "proportional", masterId: str | None = None):
    return await preview_correction(db, mode, masterId)


@router.post("/inventory-corrections")
async def apply_inventory_correction(
    confirmation: CorrectionConfirmation,
    admin: dict = Depends(require_product_admin),
    changes: PhotoChanges = Depends(photo_changes),
):
    result = await confirm_correction(
        db, confirmation.token, confirmation.mode, confirmation.masterId, str(admin["_id"]),
    )
    if result["changedLocations"]:
        changes.notify()
    return result


async def save_new_product(data: dict) -> None:
    proposed = validate_stock(data.get("stock"))

    async def plan(inventory):
        if inventory.find(data["id"]):
            raise HTTPException(409, "This product ID is already in use.")
        new_product = {**data, "stock": 0}
        combined = Inventory([*inventory.products.values(), new_product])
        if combined.master_ids[str(data["_id"])] is None:
            raise HTTPException(409, "Select an existing All product as the master inventory.")
        combined.validate_allocation(new_product, proposed)
        return InventoryWrite([insert_document("products", data)], None)

    await change_inventory(db, plan)


@router.post("", dependencies=[Depends(require_product_admin)])
async def create_product(product: ProductCreate, changes: PhotoChanges = Depends(photo_changes)):
    data = product.model_dump()
    data["_id"] = ObjectId()
    data["id"] = data.get("id") or f"prod_{data['_id']}"
    await save_new_product(data)
    changes.notify()
    data["_id"] = str(data["_id"])
    return {"success": True, "product": data}


@router.post("/with-photo", dependencies=[Depends(require_product_admin)])
async def create_product_with_photo(
    product: str = Form(...),
    photo: tuple[str, bytes | None, str | None] = Depends(read_photo),
    changes: PhotoChanges = Depends(photo_changes),
):
    try:
        data = ProductCreate.model_validate_json(product).model_dump()
    except ValidationError as error:
        raise HTTPException(422, "Enter valid product details before saving.") from error
    document_id = ObjectId()
    now = datetime.now(timezone.utc)
    data.update({
        "_id": document_id,
        "id": f"prod_{document_id}",
        "createdAt": now,
        "updatedAt": now,
        "photoUpdatedAt": now,
        **product_photo_fields(document_id, photo),
    })
    inherited = {}
    try:
        family = product_family(data)
        if family and not is_all_locations(data):
            inherited = await get_global_photos(db.products)
            shared = inherited.get(family)
            if shared and (photo[0] or photo[1]):
                data["photoBaseRevision"] = photo_revision(shared)
            elif shared:
                data.pop("photoUpdatedAt")
                data.pop("photoRevision")
        await save_new_product(data)
    except PyMongoError as error:
        logger.exception("MongoDB could not add product %s", document_id)
        raise HTTPException(503, "MongoDB could not add the product. Please try again.") from error
    changes.notify()
    apply_effective_photos([data], inherited)
    return {"success": True, "photo": photo_summary(data)}


async def find_product_for_edit(product_id: str):
    await settle_inventory(db)
    if ObjectId.is_valid(product_id):
        product = await db.products.find_one({"_id": ObjectId(product_id), **ACTIVE_PRODUCTS}, PUBLIC_PRODUCT_FIELDS)
        if product:
            return product
    return (await db.products.find_one({"_id": product_id, **ACTIVE_PRODUCTS}, PUBLIC_PRODUCT_FIELDS)
            or await db.products.find_one({"id": product_id, **ACTIVE_PRODUCTS}, PUBLIC_PRODUCT_FIELDS))


@router.put("/{product_id}/photo", dependencies=[Depends(require_product_admin)])
async def update_product_photo(
    product_id: str,
    photo: tuple[str, bytes | None, str | None] = Depends(read_photo),
    changes: PhotoChanges = Depends(photo_changes),
):
    product = await find_product_for_edit(product_id)
    if not product:
        raise HTTPException(404, "Product not found")
    if product.get("id") and await db.products.find_one(
        {"id": product["id"], "_id": {"$ne": product["_id"]}, **ACTIVE_PRODUCTS}, {"_id": 1},
    ):
        raise HTTPException(409, "More than one catalogue entry has this product ID.")

    fields = product_photo_fields(product["_id"], photo)
    unset = {"image": ""}
    if "photoData" not in fields:
        unset["photoData"] = ""
    global_update = is_all_locations(product)
    affected = []
    try:
        if global_update:
            keys = global_product_keys(product)
            affected = [
                variant async for variant in db.products.find({"_id": {"$ne": product["_id"]}, **ACTIVE_PRODUCTS}, PHOTO_LOOKUP_FIELDS)
                if product_family(variant) in keys
            ]
            unset["photoBaseRevision"] = ""
        else:
            shared = (await get_global_photos(db.products)).get(product_family(product))
            if shared:
                fields["photoBaseRevision"] = photo_revision(shared)
            else:
                unset["photoBaseRevision"] = ""
        updated = await db.products.find_one_and_update(
            {"_id": product["_id"], **ACTIVE_PRODUCTS},
            {"$set": fields, "$unset": unset, "$currentDate": {"updatedAt": True, "photoUpdatedAt": True}},
            projection=PHOTO_SUMMARY_FIELDS, return_document=ReturnDocument.AFTER,
        )
    except PyMongoError as error:
        logger.exception("MongoDB could not save the photo for product %s", product["_id"])
        raise HTTPException(503, "MongoDB could not save the product image. Please try again.") from error
    if not updated:
        raise HTTPException(404, "Product not found")
    changes.notify()
    if global_update:
        # The All document owns the shared image. Its single write updates every
        # linked location's effective photo without rewriting location records.
        photos = [photo_summary({
            **variant, "imageUrl": updated["imageUrl"], "photoUpdatedAt": updated["photoUpdatedAt"],
        }) for variant in affected]
        photos.append(photo_summary(updated))
        return {
            "success": True, "photo": photo_summary(updated), "photos": photos,
            "scope": "all", "message": "Product image updated successfully across all locations.",
        }
    return {"success": True, "photo": photo_summary(updated)}


PRODUCT_EDITABLE_FIELDS = {
    "name", "title", "price", "stock", "availability", "description", "emoji", "categoryId", "categoryName",
    "city", "serviceCity", "serviceArea", "addressId", "state", "stateName", "stateId",
    "tags", "rating", "label", "updatedAt",
}
LOCATION_EDIT_FIELDS = {"city", "serviceCity", "serviceArea", "addressId", "state", "stateName", "stateId"}


class AllocationChange(BaseModel):
    stock: StrictInt
    expectedStock: StrictInt


class InventoryAllocationUpdate(BaseModel):
    totalStock: StrictInt
    expectedTotalStock: StrictInt
    allocations: dict[str, AllocationChange]


ALLOCATION_LIMIT_ERROR = "Allocations exceed the total stock. Increase total stock or reduce state allocations."
STALE_ALLOCATIONS = "Stock changed while editing. Reopen the allocations and try again."


def allocation_master(inventory: Inventory, product_id: str) -> dict:
    master = inventory.find(product_id)
    if not master or not is_all_locations(master):
        raise HTTPException(404, "All inventory not found.")
    if inventory.master_ids[str(master["_id"])] is None:
        raise HTTPException(409, "Master inventory is ambiguous.")
    return master


@router.get("/{product_id}/allocations", dependencies=[Depends(require_product_admin)])
async def get_allocations(product_id: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    _, inventory = await inventory_snapshot(db)
    master = allocation_master(inventory, product_id)
    master_id = str(master["_id"])
    locations = sorted(inventory.locations[master_id], key=lambda location: (location_label(location).casefold(), str(location["_id"])))
    return {
        "masterId": master_id, "totalStock": stock_value(master),
        "locations": [
            {"id": str(location["_id"]), "label": location_label(location), "stock": stock_value(location)}
            for location in locations
        ],
    }


@router.put("/{product_id}/allocations", dependencies=[Depends(require_product_admin)])
async def update_allocations(product_id: str, update: InventoryAllocationUpdate | dict[str, AllocationChange],
                             changes: PhotoChanges = Depends(photo_changes)):
    async def plan(inventory):
        master = allocation_master(inventory, product_id)
        master_id = str(master["_id"])
        locations = {str(p["_id"]): p for p in inventory.locations[master_id]}
        current_total = stock_value(master)
        total_stock = current_total
        if isinstance(update, InventoryAllocationUpdate):
            allocations = update.allocations
            if update.expectedTotalStock != current_total or allocations.keys() != locations.keys():
                raise HTTPException(409, STALE_ALLOCATIONS)
            total_stock = validate_stock(update.totalStock)
        else:
            allocations = update
        if any(key not in locations for key in allocations):
            raise HTTPException(422, "These locations must belong to the selected All product.")
        allocated = inventory.allocated.get(master_id, 0)
        writes = []
        for key, allocation in allocations.items():
            location = locations[key]
            current = stock_value(location)
            if allocation.expectedStock != current:
                raise HTTPException(409, STALE_ALLOCATIONS)
            proposed = validate_stock(allocation.stock)
            allocated += proposed - current
            if proposed != current or not is_whole_stock(location.get("stock", 0)):
                writes.append(update_document("products", location["_id"], {"stock": proposed}))
        if allocated > total_stock:
            raise HTTPException(409, ALLOCATION_LIMIT_ERROR)
        if isinstance(update, InventoryAllocationUpdate) and (
            total_stock != current_total or not is_whole_stock(master.get("stock", 0))
        ):
            writes.append(update_document("products", master["_id"], {"stock": total_stock}))
        return InventoryWrite(writes, {
            "totalStock": total_stock, "allocatedStock": allocated, "unallocatedStock": total_stock - allocated,
        })

    result = await change_inventory(db, plan, prefer_transaction=True)
    changes.notify()
    return {"success": True, **result}


async def has_pending_deduction(document_id) -> bool:
    return bool(await db.orders.find_one({
        "status": {"$in": ["pending", "confirmed", "preparing", "packed", "outForDelivery"]},
        "$or": [
            {"inventoryDeductions.locationId": document_id},
            {"inventoryDeductions.masterId": document_id},
        ],
    }, {"_id": 1}))


@router.put("/{product_id}", dependencies=[Depends(require_product_admin)])
async def update_product(product_id: str, updates: dict, changes: PhotoChanges = Depends(photo_changes)):
    expected_stock = updates.pop("expectedStock", None)
    if updates.keys() - PRODUCT_EDITABLE_FIELDS:
        raise HTTPException(422, "Only editable product details can be updated here.")
    if "stock" in updates:
        validate_stock(updates["stock"])

    async def plan(inventory):
        product = inventory.find(product_id)
        if not product:
            raise HTTPException(404, "Product not found")
        key = str(product["_id"])
        values = dict(updates)
        moved = any(
            field in updates and identifier(updates[field]) != identifier(product.get(field))
            for field in LOCATION_EDIT_FIELDS
        )
        old_stock = product.get("stock", 0)
        if "stock" in updates and expected_stock is not None and expected_stock != old_stock:
            raise HTTPException(409, "Stock changed while editing. Reopen the product and try again.")
        proposed = updates.get("stock", old_stock)
        if moved:
            if await has_pending_deduction(product["_id"]):
                raise HTTPException(409, "Finish open orders before changing this stock location.")
            master_id = inventory.master_ids[key]
            if master_id and master_id != key:
                master = inventory.products[master_id]
                values["parentProductId"] = master.get("id") or master_id
            candidate = {**product, **values, "stock": proposed}
            combined = Inventory([row for row in inventory.products.values() if str(row["_id"]) != key] + [candidate])
            if inventory.locations[key] and not is_all_locations(candidate):
                raise HTTPException(409, "Keep an All product for the allocated locations.")
            if combined.summary(candidate)["needsCorrection"]:
                raise HTTPException(409, combined.summary(candidate)["issue"])
        elif "stock" in updates and proposed != old_stock:
            inventory.validate_allocation(product, proposed)
        return InventoryWrite([update_document("products", product["_id"], values)], product["_id"])

    document_id = await change_inventory(db, plan)
    changes.notify()
    updated = await db.products.find_one({"_id": document_id}, PUBLIC_PRODUCT_FIELDS)
    updated["_id"] = str(updated["_id"])
    return {"success": True, "product": updated}


@router.delete("/{product_id}", dependencies=[Depends(require_product_admin)])
async def delete_product(product_id: str, changes: PhotoChanges = Depends(photo_changes)):
    async def plan(inventory):
        product = inventory.find(product_id)
        if not product:
            raise HTTPException(404, "Product not found")
        if inventory.locations[str(product["_id"])]:
            raise HTTPException(409, "Remove linked locations before deleting their All product.")
        if await has_pending_deduction(product["_id"]):
            raise HTTPException(409, "Finish open orders before deleting this product.")
        return InventoryWrite([update_document("products", product["_id"], {"inventoryDeleted": True})], None)

    await change_inventory(db, plan)
    changes.notify()
    return {"success": True, "message": "Product deleted successfully"}
