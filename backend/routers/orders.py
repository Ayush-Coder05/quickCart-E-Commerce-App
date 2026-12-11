from collections import Counter
from hashlib import sha256
import json
from uuid import uuid4
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, HTTPException, Depends, Query, Request, Response
from pydantic import BaseModel, Field, FiniteFloat
from typing import Annotated, List, Optional, Any, Literal
from bson import ObjectId

from config.database import db, serialize_mongo
from utils.inventory import (
    ACTIVE_PRODUCTS, Inventory, InventoryWrite, change_inventory, enabled_for_sale, insert_document,
    inventory_snapshot, location_rank, settle_inventory, stock_value, update_document,
)
from utils.inventory_allocations import allocation_inventory, editable_locations
from utils.inventory_locations import address_reference, first_text, inline_address, postal_code, street_address
from utils.product_families import is_allocation_master
from utils.product_photos import (
    PHOTO_LOOKUP_FIELDS, PUBLIC_PRODUCT_FIELDS, apply_effective_photos, get_global_photos, index_global_photos,
)
from utils.security import get_current_user, get_current_user_optional

router = APIRouter(prefix="/api/orders", tags=["orders"])

DELIVERED_ORDER_FILTER = {"status": "delivered"}
OrderStatus = Literal["confirmed", "preparing", "packed", "outForDelivery", "delivered", "cancelled"]
NEXT_ORDER_STATUS = {
    "confirmed": "preparing",
    "preparing": "packed",
    "packed": "outForDelivery",
    "outForDelivery": "delivered",
}
# Older pending orders are displayed as Confirmed.
ACTIVE_ORDER_FILTER = {"status": {"$in": [*NEXT_ORDER_STATUS, "pending"]}}

async def require_dashboard_admin(user: dict = Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user

class OrderItem(BaseModel):
    id: str
    title: str
    quantity: int = Field(strict=True, gt=0, le=100_000)
    price: FiniteFloat
    imageUrl: Optional[str] = ""

class CreateOrderRequest(BaseModel):
    cartItems: List[OrderItem] = Field(min_length=1, max_length=200)
    selectedAddress: dict
    grandTotal: FiniteFloat
    itemTotal: FiniteFloat
    deliveryFee: FiniteFloat
    freeDelivery: Optional[bool] = False
    paymentMethod: Optional[str] = "Cash on Delivery"
    checkoutRequestId: str | None = Field(default=None, min_length=12, max_length=100)

class StatusUpdateRequest(BaseModel):
    status: OrderStatus

def notify_catalogue(request: Request) -> None:
    changes = getattr(request.app.state, "product_photo_changes", None)
    if changes:
        changes.notify()


async def delivery_address(owner: str, address_id: str) -> dict:
    query = {"_id": ObjectId(address_id)} if ObjectId.is_valid(address_id) else {"id": address_id}
    address = await db.addresses.find_one({"userId": owner, **query}, {"userId": 0})
    if address is None:
        raise HTTPException(404, "Delivery address not found.")
    document_id = str(address.pop("_id"))
    alias = address.get("id") if address_id == document_id else document_id
    return {**address, "id": address_id, "addressId": alias or document_id}


@router.get("/stock")
async def get_order_stock(
    response: Response, productId: Annotated[list[str], Query(min_length=1, max_length=200)],
    stateName: str | None = None, addressId: str | None = None, user: dict = Depends(get_current_user),
):
    response.headers["Cache-Control"] = "no-store"
    address = await delivery_address(str(user["_id"]), addressId) if addressId else None
    _, inventory = await inventory_snapshot(db)
    limits = {}
    for product_id in dict.fromkeys(productId):
        product = inventory.find(product_id)
        if not product or not enabled_for_sale(product):
            limits[product_id] = 0
        elif address is None:
            row = {"_id": product["_id"]}
            inventory.display([row], stateName)
            limits[product_id] = row["availableStock"]
        else:
            try:
                location = inventory.select_location(product, address)
            except HTTPException as error:
                if error.status_code != 409:
                    raise
                limits[product_id] = 0
            else:
                limits[product_id] = stock_value(location) if inventory.can_sell(location) else 0
    return {"success": True, "limits": limits}


@router.post("")
async def create_order(req: CreateOrderRequest, request: Request, user: dict = Depends(get_current_user)):
    owner = str(user["_id"])
    request_key = req.checkoutRequestId or uuid4().hex
    fingerprint = sha256(json.dumps({
        "items": [(item.id, item.quantity, item.price) for item in req.cartItems],
        "address": req.selectedAddress.get("id") or req.selectedAddress, "total": req.grandTotal,
    }, sort_keys=True).encode()).hexdigest()
    doc_id = ObjectId(sha256(f"{owner}:{request_key}".encode()).hexdigest()[:24])

    async def plan(inventory):
        existing = await db.orders.find_one({"_id": doc_id, "userId": owner})
        if existing:
            if existing.get("checkoutFingerprint") != fingerprint:
                raise HTTPException(409, "This checkout request was already used for a different order.")
            return InventoryWrite([], existing)

        address = req.selectedAddress
        if address_id := address.get("id"):
            if not isinstance(address_id, str):
                raise HTTPException(422, "Select a valid delivery address.")
            address = await delivery_address(owner, address_id)

        deductions = Counter()
        checkout_items = []
        for item in req.cartItems:
            product = inventory.find(item.id)
            if not product:
                raise HTTPException(409, f"{item.title} is no longer available.")
            if inventory.summary(product)["needsCorrection"]:
                raise HTTPException(409, f"Stock for {product.get('title') or item.title} needs inventory correction.")
            if not enabled_for_sale(product):
                raise HTTPException(409, f"{product.get('title') or item.title} is unavailable for sale.")
            location = inventory.select_location(product, address)
            location_id = str(location["_id"])
            if not inventory.can_sell(location):
                raise HTTPException(409, f"{location.get('title') or item.title} is out of stock at your delivery location.")
            if round(item.price, 2) != round(float(location.get("price") or 0), 2):
                raise HTTPException(409, f"The price for {location.get('title') or item.title} changed. Review your cart and delivery location.")
            deductions[location_id] += item.quantity
            checkout_items.append({**item.model_dump(), "id": location.get("id") or location_id,
                                   "title": location.get("title") or item.title})

        decreases = Counter(deductions)
        stock_effect = []
        for location_id, quantity in deductions.items():
            location = inventory.products[location_id]
            master = inventory.master_ids[location_id]
            if master != location_id:
                decreases[master] += quantity
            stock_effect.append({
                "locationId": location["_id"], "masterId": inventory.products[master]["_id"], "quantity": quantity,
            })

        writes = []
        for product_id, quantity in decreases.items():
            product = inventory.products[product_id]
            remaining = stock_value(product) - quantity
            if remaining < 0:
                raise HTTPException(409, f"Insufficient stock for {product.get('title') or 'this item'} at your delivery location.")
            writes.append(update_document("products", product["_id"], {"stock": remaining}))

        subtotal = round(sum(item["price"] * item["quantity"] for item in checkout_items), 2)
        delivery_fee = 0 if subtotal >= 200 or not subtotal else 30
        if round(req.grandTotal, 2) != round(subtotal + delivery_fee, 2):
            raise HTTPException(409, "Your order total changed. Review your cart and try again.")
        now = datetime.now(timezone.utc)
        order = {
            "_id": doc_id, "orderId": f"order_{doc_id}", "userId": owner,
            "userEmail": user.get("email", ""), "customerName": user.get("fullName") or user.get("name"),
            "items": checkout_items, "total": subtotal + delivery_fee, "subtotal": subtotal,
            "deliveryCharge": delivery_fee, "freeDelivery": not delivery_fee,
            "status": "confirmed", "paymentMethod": req.paymentMethod,
            "estimatedDelivery": now + timedelta(minutes=45), "deliveryAddress": address,
            "createdAt": now, "updatedAt": now, "inventoryDeductions": stock_effect,
            "checkoutFingerprint": fingerprint,
        }
        return InventoryWrite([*writes, insert_document("orders", order)], order)

    order = await change_inventory(db, plan)
    notify_catalogue(request)
    return {"success": True, "orderId": order["orderId"], "order": serialize_mongo(order),
            "estimatedDelivery": order["estimatedDelivery"].isoformat()}

@router.get("/stats")
async def get_order_stats(admin: dict = Depends(require_dashboard_admin)):
    _, inventory = await inventory_snapshot(db)
    total_orders = await db.orders.count_documents({})
    pending_orders = await db.orders.count_documents(ACTIVE_ORDER_FILTER)
    
    delivered_totals = await db.orders.aggregate([
        {"$match": DELIVERED_ORDER_FILTER},
        {"$group": {"_id": None, "total": {"$sum": "$total"}}},
    ]).to_list(length=1)
    delivered_rev = delivered_totals[0]["total"] if delivered_totals else 0

    recent_orders = await db.orders.find().sort("createdAt", -1).limit(10).to_list(10)
    low_ids = [product["_id"] for product in inventory.products.values() if stock_value(product) <= 5][:10]
    low_stock_items = await db.products.find({"_id": {"$in": low_ids}}, PUBLIC_PRODUCT_FIELDS).to_list(10)
    inventory.display(low_stock_items)
    if low_stock_items:
        apply_effective_photos(low_stock_items, await get_global_photos(db.products))
    total_users = await db.users.count_documents({})
    available_items = {
        inventory.master_ids[product_id]
        for product_id, product in inventory.products.items()
        if not is_allocation_master(product) and inventory.can_sell(product)
    } - {None}
    total_inventory = sum(
        stock_value(product) for key, product in inventory.products.items() if inventory.master_ids[key] == key
    )

    return {
        "success": True,
        "stats": {
            "totalUsers": total_users,
            "totalOrders": total_orders,
            "deliveredRev": delivered_rev,
            "availableItems": len(available_items),
            "totalInventory": total_inventory,
            "pendingOrders": pending_orders,
        },
        "recentOrders": serialize_mongo(recent_orders),
        "lowStockItems": serialize_mongo(low_stock_items),
    }

def available_address(inventory: Inventory, location: dict) -> dict | None:
    reference = address_reference(location)
    address = inventory.addresses.get(reference) if reference else inline_address(location)
    if address is None or address.get("active") is False or not inventory.can_sell(location):
        return None
    if reference and location_rank(location, {**address, "addressId": reference}) is None:
        return None
    state = first_text(address, "stateName", "state") or first_text(location, "stateName", "state")
    city = first_text(address, "city", "serviceCity") or first_text(location, "city", "serviceCity")
    street = street_address(address)
    if not street or not city or not state:
        return None
    return {
        "id": str(location["_id"]), "state": state, "city": city,
        "serviceAddress": ", ".join(filter(None, (street, first_text(address, "landmark")))),
        "postalCode": postal_code(address) or postal_code(location),
        "stock": stock_value(location), "availability": "available",
    }


def grouped_products(inventory: Inventory) -> list[dict]:
    products = []
    for key, master in inventory.products.items():
        master_id = inventory.master_ids[key]
        if master_id is not None and master_id != key:
            continue
        row = dict(master)
        manages_allocations = is_allocation_master(master)
        allocations = editable_locations(inventory, master)
        addresses = [address for location in allocations if (address := available_address(inventory, location))]
        addresses.sort(key=lambda address: (
            address["city"].casefold(), address["state"].casefold(), address["serviceAddress"].casefold(), address["id"],
        ))
        summary = inventory.summary(master)
        if not manages_allocations and master_id == key:
            summary.update(allocatedStock=stock_value(master), unallocatedStock=0)
        row.update(
            inventory=summary, availableAddresses=addresses,
            allocationInventory=allocation_inventory(inventory, master) if master_id == key else None,
            allocationCount=len(allocations) if manages_allocations else 0,
            locationSearch=[first_text(location, field) for location in allocations
                            for field in ("title", "name", "stateName", "state", "city", "serviceCity") if location.get(field)],
            configuredAvailability=master.get("availability") or "available",
            availability=("unavailable" if not enabled_for_sale(master) else
                          "available" if any(inventory.can_sell(location) for location in allocations) else "out_of_stock"),
        )
        products.append(row)
    apply_effective_photos(products, index_global_photos(list(inventory.products.values())))
    return products


@router.get("/stats/{metric}")
async def get_dashboard_details(
    metric: Literal["users", "orders", "revenue", "available", "active"],
    response: Response,
    admin: dict = Depends(require_dashboard_admin),
    status: OrderStatus | None = None,
    grouped: bool = False,
):
    if metric == "available" and grouped:
        response.headers["Cache-Control"] = "no-store"
        _, inventory = await inventory_snapshot(db, fields=PUBLIC_PRODUCT_FIELDS)
        return {"success": True, "products": serialize_mongo(grouped_products(inventory))}
    await settle_inventory(db)
    if metric == "users":
        fields = {"fullName": 1, "name": 1, "email": 1, "mobile": 1, "role": 1, "createdAt": 1}
        users = await db.users.find({}, fields).sort("createdAt", -1).to_list(length=None)
        return {"success": True, "users": serialize_mongo(users)}

    if metric == "available":
        products = await db.products.find(ACTIVE_PRODUCTS, PUBLIC_PRODUCT_FIELDS).to_list(length=None)
        _, inventory = await inventory_snapshot(db)
        inventory.display(products)
        if products:
            apply_effective_photos(products, await get_global_photos(db.products))
        return {"success": True, "products": serialize_mongo(products)}

    if metric == "revenue":
        return await get_revenue_details()

    order_filter = ACTIVE_ORDER_FILTER if metric == "active" else {}
    if status is not None:
        order_filter = {"status": {"$in": ["confirmed", "pending"]} if status == "confirmed" else status}
    orders = await db.orders.find(order_filter).sort("createdAt", -1).to_list(length=None)
    return {"success": True, "orders": serialize_mongo(orders)}

async def get_revenue_details():
    fields = {
        "orderId": 1, "userId": 1, "customerName": 1, "userEmail": 1,
        "total": 1, "deliveredAt": 1, "updatedAt": 1,
    }
    orders = await db.orders.find(DELIVERED_ORDER_FILTER, fields).sort(
        [("deliveredAt", -1), ("updatedAt", -1)]
    ).to_list(length=None)
    user_ids = {str(order["userId"]) for order in orders if order.get("userId") and not order.get("customerName")}
    customers = {}
    if user_ids:
        ids = list(user_ids) + [ObjectId(user_id) for user_id in user_ids if ObjectId.is_valid(user_id)]
        users = await db.users.find({"_id": {"$in": ids}}, {"fullName": 1, "name": 1}).to_list(length=None)
        customers = {str(user["_id"]): user.get("fullName") or user.get("name") for user in users}

    details = []
    for order in orders:
        delivered_at = order.get("deliveredAt") or order.get("updatedAt")
        if isinstance(delivered_at, datetime) and delivered_at.tzinfo is None:
            delivered_at = delivered_at.replace(tzinfo=timezone.utc)
        details.append({
            "orderId": order.get("orderId") or str(order["_id"]),
            "customerName": order.get("customerName") or customers.get(str(order.get("userId"))) or order.get("userEmail"),
            "deliveredAt": delivered_at,
            "total": order.get("total") or 0,
        })
    return {"success": True, "orders": serialize_mongo(details), "totalRevenue": sum(order["total"] for order in details)}

@router.get("")
async def get_orders(user: dict = Depends(get_current_user_optional)):
    await settle_inventory(db)
    query = {} if (not user or user.get("role") == "admin") else {"userId": str(user["_id"])}
    orders = await db.orders.find(query).sort("createdAt", -1).to_list(200)
    return {"success": True, "orders": serialize_mongo(orders)}


async def add_catalog_images(items: list[dict]) -> None:
    product_ids = {item["id"] for item in items if isinstance(item.get("id"), str) and item["id"]}
    if not product_ids:
        return

    query = {"id": {"$in": list(product_ids)}}
    object_ids = [ObjectId(product_id) for product_id in product_ids if ObjectId.is_valid(product_id)]
    if object_ids:
        query = {"$or": [query, {"_id": {"$in": object_ids}}]}

    products = await db.products.find(query, PHOTO_LOOKUP_FIELDS).to_list(length=None)
    if products:
        apply_effective_photos(products, await get_global_photos(db.products))
    products_by_id = {str(product["_id"]): product for product in products}
    products_by_id.update({product["id"]: product for product in products if isinstance(product.get("id"), str)})

    for item in items:
        product = products_by_id.get(item.get("id"))
        if product and (product.get("imageUrl") or product.get("photoUpdatedAt")):
            item["productImage"] = {
                "url": product.get("imageUrl") or "",
                "updatedAt": product.get("photoUpdatedAt") or product.get("updatedAt"),
            }


@router.get("/{order_id}")
async def get_order_by_id(order_id: str, user: dict = Depends(get_current_user)):
    await settle_inventory(db)
    order = await db.orders.find_one({"orderId": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if user.get("role") != "admin" and order.get("userId") != str(user["_id"]):
        raise HTTPException(status_code=403, detail="Forbidden")

    await add_catalog_images(order.get("items") or [])
    return {"success": True, "order": serialize_mongo(order)}

@router.patch("/{order_id}/status")
async def update_order_status(order_id: str, req: StatusUpdateRequest, request: Request, user: dict = Depends(get_current_user)):
    async def plan(inventory):
        order = await db.orders.find_one({"orderId": order_id})
        if not order:
            raise HTTPException(status_code=404, detail="Order not found")

        if user.get("role") != "admin":
            if order.get("userId") != str(user.get("_id")):
                raise HTTPException(status_code=403, detail="Forbidden")
            if req.status != "cancelled":
                raise HTTPException(status_code=400, detail="Cannot modify this order.")

        stored_status = order.get("status")
        current_status = "confirmed" if stored_status == "pending" or not stored_status else stored_status
        if current_status == req.status:
            return InventoryWrite([], order)
        next_status = NEXT_ORDER_STATUS.get(current_status)
        if next_status is None or req.status not in {next_status, "cancelled"}:
            raise HTTPException(status_code=409, detail="This status change is unavailable. Refresh the order and try again.")

        now = datetime.now(timezone.utc)
        changes = {"status": req.status, "updatedAt": now}
        writes = []
        if req.status == "delivered":
            changes["deliveredAt"] = now
        if req.status == "cancelled":
            changes["cancelledAt"] = now
            restored = Counter()
            for deduction in order.get("inventoryDeductions", []):
                for stock_id in {deduction["locationId"], deduction["masterId"]}:
                    restored[stock_id] += deduction["quantity"]
            for stock_id, quantity in restored.items():
                product = inventory.products.get(str(stock_id))
                if not product:
                    raise HTTPException(409, "A stock location is unavailable. Contact an administrator before cancelling.")
                writes.append(update_document("products", stock_id, {"stock": stock_value(product) + quantity}))

        writes.append(update_document("orders", order["_id"], changes))
        return InventoryWrite(writes, {**order, **changes})

    order = await change_inventory(db, plan)
    notify_catalogue(request)
    return {"success": True, "order": serialize_mongo(order)}
