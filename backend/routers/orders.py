import time
import random
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import List, Optional, Any, Literal
from bson import ObjectId

from config.database import db, serialize_mongo
from utils.security import get_current_user, get_current_user_optional

router = APIRouter(prefix="/api/orders", tags=["orders"])

DELIVERED_ORDER_FILTER = {"status": "delivered"}
ACTIVE_ORDER_FILTER = {"status": {"$in": ["confirmed", "preparing", "outForDelivery"]}}
AVAILABLE_PRODUCT_FILTER = {"availability": "available", "stock": {"$gt": 0}}

async def require_dashboard_admin(user: dict = Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user

class OrderItem(BaseModel):
    id: str
    title: str
    quantity: int
    price: float
    imageUrl: Optional[str] = ""

class CreateOrderRequest(BaseModel):
    cartItems: List[OrderItem]
    selectedAddress: dict
    grandTotal: float
    itemTotal: float
    deliveryFee: float
    freeDelivery: Optional[bool] = False
    paymentMethod: Optional[str] = "Cash on Delivery"

class StatusUpdateRequest(BaseModel):
    status: str

@router.post("")
async def create_order(req: CreateOrderRequest, user: dict = Depends(get_current_user)):
    order_id = f"order_{int(time.time() * 1000)}_{random.randint(1000, 9999)}"
    estimated_delivery = datetime.now(timezone.utc) + timedelta(minutes=45)

    order_doc = {
        "orderId": order_id,
        "userId": str(user["_id"]),
        "userEmail": user.get("email", ""),
        "customerName": user.get("fullName") or user.get("name"),
        "items": [item.dict() for item in req.cartItems],
        "total": req.grandTotal,
        "subtotal": req.itemTotal,
        "deliveryCharge": req.deliveryFee,
        "freeDelivery": bool(req.freeDelivery),
        "status": "confirmed",
        "paymentMethod": req.paymentMethod,
        "estimatedDelivery": estimated_delivery,
        "deliveryAddress": req.selectedAddress,
        "createdAt": datetime.now(timezone.utc),
        "updatedAt": datetime.now(timezone.utc),
    }

    res = await db.orders.insert_one(order_doc)
    order_doc["_id"] = str(res.inserted_id)

    return {
        "success": True,
        "orderId": order_id,
        "order": serialize_mongo(order_doc),
        "estimatedDelivery": estimated_delivery.isoformat(),
    }

@router.get("/stats")
async def get_order_stats(admin: dict = Depends(require_dashboard_admin)):
    total_orders = await db.orders.count_documents({})
    pending_orders = await db.orders.count_documents(ACTIVE_ORDER_FILTER)
    
    delivered_totals = await db.orders.aggregate([
        {"$match": DELIVERED_ORDER_FILTER},
        {"$group": {"_id": None, "total": {"$sum": "$total"}}},
    ]).to_list(length=1)
    delivered_rev = delivered_totals[0]["total"] if delivered_totals else 0

    recent_orders = await db.orders.find().sort("createdAt", -1).limit(10).to_list(10)
    low_stock_items = await db.products.find({"stock": {"$lte": 5}}).limit(10).to_list(10)
    total_users = await db.users.count_documents({})
    available_items = await db.products.count_documents(AVAILABLE_PRODUCT_FILTER)

    return {
        "success": True,
        "stats": {
            "totalUsers": total_users,
            "totalOrders": total_orders,
            "deliveredRev": delivered_rev,
            "availableItems": available_items,
            "pendingOrders": pending_orders,
        },
        "recentOrders": serialize_mongo(recent_orders),
        "lowStockItems": serialize_mongo(low_stock_items),
    }

@router.get("/stats/{metric}")
async def get_dashboard_details(
    metric: Literal["users", "orders", "revenue", "available", "active"],
    admin: dict = Depends(require_dashboard_admin),
):
    if metric == "users":
        fields = {"fullName": 1, "name": 1, "email": 1, "mobile": 1, "role": 1, "createdAt": 1}
        users = await db.users.find({}, fields).sort("createdAt", -1).to_list(length=None)
        return {"success": True, "users": serialize_mongo(users)}

    if metric == "available":
        products = await db.products.find(AVAILABLE_PRODUCT_FILTER).to_list(length=None)
        return {"success": True, "products": serialize_mongo(products)}

    if metric == "revenue":
        return await get_revenue_details()

    order_filter = ACTIVE_ORDER_FILTER if metric == "active" else {}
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

    products = await db.products.find(query, {"id": 1, "imageUrl": 1, "updatedAt": 1}).to_list(length=None)
    products_by_id = {str(product["_id"]): product for product in products}
    products_by_id.update({product["id"]: product for product in products if isinstance(product.get("id"), str)})

    for item in items:
        product = products_by_id.get(item.get("id"))
        if product and product.get("imageUrl"):
            item["productImage"] = {"url": product["imageUrl"], "updatedAt": product.get("updatedAt")}


@router.get("/{order_id}")
async def get_order_by_id(order_id: str, user: dict = Depends(get_current_user)):
    order = await db.orders.find_one({"orderId": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if user.get("role") != "admin" and order.get("userId") != str(user["_id"]):
        raise HTTPException(status_code=403, detail="Forbidden")

    await add_catalog_images(order.get("items") or [])
    return {"success": True, "order": serialize_mongo(order)}

@router.patch("/{order_id}/status")
async def update_order_status(order_id: str, req: StatusUpdateRequest, user: dict = Depends(get_current_user_optional)):
    order = await db.orders.find_one({"orderId": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if user and user.get("role") != "admin":
        if order.get("userId") != str(user.get("_id")):
            raise HTTPException(status_code=403, detail="Forbidden")
        if req.status != "cancelled" or order.get("status") == "delivered":
            raise HTTPException(status_code=400, detail="Cannot modify this order.")

    now = datetime.now(timezone.utc)
    query = {"orderId": order_id}
    changes = {"status": req.status, "updatedAt": now}
    if req.status == "delivered":
        query["status"] = {"$ne": "delivered"}
        changes["deliveredAt"] = now
    await db.orders.update_one(query, {"$set": changes})

    updated = await db.orders.find_one({"orderId": order_id})
    return {"success": True, "order": serialize_mongo(updated)}
