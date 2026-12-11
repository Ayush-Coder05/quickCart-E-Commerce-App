import asyncio
import base64
import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import uuid4

from bson import ObjectId
from fastapi import FastAPI
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import MongoClient

from routers import orders, products
from utils import security
from utils.address_backfill import backfill_delivery_addresses


MONGO_TEST_URI = os.environ.get("QUICKCART_TEST_MONGO_URI")
CORRECTIONS = "/api/products/inventory-corrections"


@skipUnless(MONGO_TEST_URI, "Set QUICKCART_TEST_MONGO_URI to run MongoDB integration tests")
class InventoryCorrectionAPITests(TestCase):
    def setUp(self):
        from fastapi.testclient import TestClient

        stack = self.enterContext(ExitStack())
        server = stack.enter_context(MongoClient(MONGO_TEST_URI, serverSelectionTimeoutMS=3000))
        self.database = server[f"quickcart_inventory_test_{uuid4().hex}"]
        stack.callback(server.drop_database, self.database.name)
        motor = AsyncIOMotorClient(MONGO_TEST_URI, serverSelectionTimeoutMS=3000)
        stack.callback(motor.close)
        for module in (products, orders, security):
            stack.enter_context(patch.object(module, "db", motor[self.database.name]))
        app = FastAPI()
        app.include_router(products.router)
        app.include_router(orders.router)
        self.client = stack.enter_context(TestClient(app))
        self.admin = self.auth("admin-fake")
        self.customer = self.auth("shopper-fake")
        self.database.users.insert_many([
            {"_id": "admin-fake", "role": "admin"}, {"_id": "shopper-fake", "role": "customer"},
        ])
        self.original_products = [
            self.product("salt", "All", 100),
            self.product("salt-bihar", "Bihar", 70, "salt"),
            {**self.product("salt-delhi", "Delhi", 50, "salt"), "serviceArea": "110001", "addressId": "delivery-delhi"},
            self.product("tea", "All", 7),
            {**self.product("tea-bihar", "Bihar", 8, "tea"), "availability": "out_of_stock"},
            self.product("tea-delhi", "Delhi", 8, "tea"),
            self.product("rice", "All", 9),
            self.product("rice-bihar", "Bihar", 0, "rice"),
            self.product("rice-delhi", "Delhi", 3, "rice"),
        ]
        self.database.products.insert_many(self.original_products)
        self.database.addresses.insert_one({"id": "delivery-delhi", "userId": "shopper-fake", "state": "Delhi", "postalCode": "110001"})
        self.reserved_order = {
            "_id": "existing-order", "orderId": "existing-order", "status": "confirmed", "userId": "shopper-fake",
            "inventoryDeductions": [{"locationId": "salt-bihar", "masterId": "salt", "quantity": 2}],
        }
        self.database.orders.insert_one(self.reserved_order)

    @staticmethod
    def auth(user_id):
        return {"Authorization": f"Bearer {security.create_access_token(user_id)}"}

    @staticmethod
    def product(product_id, state, stock, parent_id=None):
        return {
            "_id": product_id, "id": product_id, "stateName": state, "parentProductId": parent_id, "stock": stock,
            "title": "Same title", "price": 100, "categoryId": "c_grocery", "description": "Keep", "imageUrl": "https://example.com/photo.jpg",
            "availability": "available",
        }

    def preview(self, **params):
        response = self.client.get(f"{CORRECTIONS}/preview", params=params, headers=self.admin)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def confirm(self, preview):
        return self.client.post(CORRECTIONS, json={key: preview[key] for key in ("token", "mode", "masterId")}, headers=self.admin)

    def stock(self, *product_ids):
        return [self.database.products.find_one({"_id": product_id})["stock"] for product_id in product_ids]

    def test_address_backfill_splits_only_covered_stock_and_is_repeatable(self):
        self.database.products.insert_many([
            self.product("milk", "All", 100),
            self.product("milk-bihar", "Bihar", 50, "milk"),
            self.product("biscuits", "Bihar", 35),
            self.product("coconut", "Goa", 35),
        ])
        self.database.addresses.insert_many([
            {"id": "patna-first", "userId": "shopper-fake", "state": "Bihar", "city": "Patna", "streetArea": "Test Road"},
            {"id": "patna-second", "userId": "shopper-fake", "state": "Bihar", "city": "Patna", "streetArea": "Sample Road"},
        ])

        async def run(apply):
            motor = AsyncIOMotorClient(MONGO_TEST_URI, serverSelectionTimeoutMS=3000)
            try:
                return await backfill_delivery_addresses(motor[self.database.name], apply=apply)
            finally:
                motor.close()

        preview = asyncio.run(run(False))
        self.assertEqual(preview, {"products": 2, "addresses": 2, "allocations": 4, "backupId": None})
        self.assertEqual(self.stock("milk", "milk-bihar", "biscuits", "coconut"), [100, 50, 35, 35])
        applied = asyncio.run(run(True))
        self.assertEqual(applied["allocations"], 4)
        self.assertEqual(self.stock("milk", "milk-bihar", "biscuits", "coconut"), [100, 18, 35, 35])
        self.assertEqual(asyncio.run(run(True))["allocations"], 0)
        self.assertEqual(self.database.inventoryCorrectionBackups.count_documents({"kind": "deliveryAddressBackfill"}), 1)

        response = self.client.get("/api/orders/stats/available?grouped=true", headers=self.admin)
        items = {product["id"]: product for product in response.json()["products"]}
        for product_id, total, allocated, share in (("milk", 100, 50, 16), ("biscuits", 35, 35, 11)):
            item = items[product_id]
            self.assertEqual((item["inventory"]["totalStock"], item["inventory"]["allocatedStock"]), (total, allocated))
            self.assertEqual([address["stock"] for address in item["availableAddresses"]], [share, share])
            self.assertEqual(item["allocationInventory"]["states"], ["Bihar"])
            self.assertEqual(item["allocationCount"], 3)
            editor = self.client.get(f"/api/products/{product_id}/allocations", headers=self.admin)
            self.assertEqual(editor.status_code, 200)
            self.assertEqual(item["allocationInventory"], editor.json())
            self.assertEqual([location["label"] for location in editor.json()["locations"]], [
                "Bihar", "Bihar · Patna · Sample Road", "Bihar · Patna · Test Road",
            ])
            saved = self.client.get("/api/orders/stock", params={"productId": product_id, "addressId": "patna-first"},
                                    headers=self.customer)
            self.assertEqual(saved.json()["limits"][product_id], share)
            fallback = self.client.post("/api/orders", headers=self.customer, json={
                "cartItems": [{"id": product_id, "title": product_id, "quantity": 1, "price": 100}],
                "selectedAddress": {"state": "Bihar", "city": "Patna", "streetArea": "Third Road"},
                "grandTotal": 130, "itemTotal": 100, "deliveryFee": 30,
            })
            self.assertEqual(fallback.status_code, 200, fallback.text)
        self.assertEqual(items["coconut"]["availableAddresses"], [])
        self.assertEqual(items["coconut"]["allocationInventory"]["states"], ["Goa"])
        storefront = self.client.get("/api/products", params={"limit": 100}).json()["products"]
        self.assertFalse(any(product.get("allocationOnly") for product in storefront))

    def test_single_location_product_can_edit_totals_and_availability_in_the_same_sheet(self):
        self.database.products.insert_one(self.product("coconut", "Goa", 35))
        endpoint = "/api/products/coconut/allocations"
        existing = self.client.get(endpoint, headers=self.admin).json()
        self.assertEqual(existing["locations"], [
            {"id": "coconut", "label": "Goa", "state": "Goa", "stock": 35, "availability": "available"},
        ])
        payload = {"totalStock": 40, "expectedTotalStock": 35, "allocations": {
            "coconut": {"stock": 30, "expectedStock": 35, "availability": "out_of_stock", "expectedAvailability": "available"},
        }}
        self.assertEqual(self.client.put(endpoint, json={**payload, "totalStock": 29}, headers=self.admin).status_code, 409)
        saved = self.client.put(endpoint, json=payload, headers=self.admin)
        self.assertEqual(saved.json(), {"success": True, "totalStock": 40, "allocatedStock": 30, "unallocatedStock": 10})
        self.assertEqual(self.client.put(endpoint, json=payload, headers=self.admin).status_code, 409)
        editor = self.client.get(endpoint, headers=self.admin).json()
        location, = editor["locations"]
        self.assertEqual((location["label"], location["stock"], location["availability"]), ("Goa", 30, "out_of_stock"))
        item = self.client.get("/api/products/coconut", params={"stateName": "Goa"}).json()["product"]
        self.assertEqual((item["stock"], item["availableStock"]), (40, 0))
        saved = self.client.put(endpoint, headers=self.admin, json={
            location["id"]: {"stock": 31, "expectedStock": 30, "availability": "available", "expectedAvailability": "out_of_stock"},
        })
        self.assertEqual(saved.status_code, 200, saved.text)
        item = self.client.get("/api/products/coconut", params={"stateName": "Goa"}).json()["product"]
        self.assertEqual((item["stock"], item["availableStock"]), (40, 31))

    def test_grouped_addresses_and_stock_persist_in_a_new_session(self):
        from fastapi.testclient import TestClient

        address_id = ObjectId()
        master_id = ObjectId()
        self.database.addresses.insert_many([
            {"_id": address_id, "id": "lucknow", "state": "Uttar Pradesh", "city": "Lucknow",
             "houseFlat": "42", "streetArea": "Test Lane", "postalCode": "226001", "phone": "private"},
            {"id": "unrelated", "state": "Bihar", "city": "Patna", "streetArea": "Unrelated Lane"},
        ])
        endpoint = "/api/orders/stats/available?grouped=true"
        self.database.products.insert_many([
            {**self.product("coffee", "All", 2000), "_id": master_id},
            {**self.product("coffee-bihar", "Bihar", 600, "coffee"), "city": "Patna", "serviceAddress": "10 Test Road"},
            {**self.product("coffee-bihar-other", " bIHAR ", 200, "coffee"), "city": "Vaishali",
             "serviceAddress": "8 Market Street"},
            {**self.product("coffee-up", "Uttar Pradesh", 600, "coffee"), "addressId": "lucknow"},
            {**self.product("coffee-delhi", "Delhi", 300, "coffee"), "city": "New Delhi",
             "serviceAddress": "4 Sample Street", "availability": "out_of_stock"},
            {**self.product("coffee-goa", "Goa", 0, "coffee"), "city": "Panaji", "serviceAddress": "2 Sample Road"},
            self.product("coffee-karnataka", "Karnataka", 100, "coffee"),
        ])

        def coffee(client, headers):
            response = client.get(endpoint, headers=headers)
            self.assertEqual(response.status_code, 200, response.text)
            products = response.json()["products"]
            self.assertEqual([product["id"] for product in products if product["id"].startswith("coffee")], ["coffee"])
            return next(product for product in products if product["id"] == "coffee")

        self.assertEqual(self.client.get(endpoint).status_code, 401)
        self.assertEqual(self.client.get(endpoint, headers=self.customer).status_code, 403)
        item = coffee(self.client, self.admin)
        editor_url = f"/api/products/{master_id}/allocations"
        expected_states = ["Bihar", "Delhi", "Goa", "Karnataka", "Uttar Pradesh"]
        self.assertEqual(item["allocationInventory"]["states"], expected_states)
        self.assertEqual(item["allocationInventory"], self.client.get(editor_url, headers=self.admin).json())
        rows = {loc["id"]: loc for loc in item["allocationInventory"]["locations"]}
        self.assertEqual(rows["coffee-delhi"]["availability"], "out_of_stock")
        self.assertEqual(rows["coffee-goa"]["stock"], 0)
        self.assertEqual(rows["coffee-karnataka"]["state"], "Karnataka")
        self.assertEqual(item["availableAddresses"], [
            {"id": "coffee-up", "state": "Uttar Pradesh", "city": "Lucknow", "serviceAddress": "42, Test Lane",
             "postalCode": "226001", "stock": 600, "availability": "available"},
            {"id": "coffee-bihar", "state": "Bihar", "city": "Patna", "serviceAddress": "10 Test Road",
             "postalCode": "", "stock": 600, "availability": "available"},
            {"id": "coffee-bihar-other", "state": "bIHAR", "city": "Vaishali", "serviceAddress": "8 Market Street",
             "postalCode": "", "stock": 200, "availability": "available"},
        ])
        self.assertEqual((item["inventory"]["allocatedStock"], item["inventory"]["unallocatedStock"]), (1800, 200))
        url = "/api/products/coffee/allocations/coffee-up"
        payload = {"stock": 700, "expectedStock": 600, "availability": "out_of_stock", "expectedAvailability": "available"}
        self.assertEqual(self.client.put(url, json=payload, headers=self.customer).status_code, 403)
        self.assertEqual(self.client.put(url.replace("coffee-up", "tea-bihar"), json=payload, headers=self.admin).status_code, 404)
        self.assertEqual(self.client.put(url, json={**payload, "stock": -1}, headers=self.admin).status_code, 422)
        self.assertEqual(self.client.put(url, json={**payload, "stock": 801}, headers=self.admin).status_code, 409)
        saved = self.client.put(url, json=payload, headers=self.admin)
        self.assertEqual(saved.json(), {"success": True, "totalStock": 2000, "allocatedStock": 1900, "unallocatedStock": 100})
        self.assertEqual(self.client.put(url, json=payload, headers=self.admin).status_code, 409)
        app = FastAPI()
        app.include_router(orders.router)
        with ExitStack() as stack:
            motor = AsyncIOMotorClient(MONGO_TEST_URI, serverSelectionTimeoutMS=3000)
            stack.callback(motor.close)
            for module in (orders, security):
                stack.enter_context(patch.object(module, "db", motor[self.database.name]))
            restarted = stack.enter_context(TestClient(app))
            item = coffee(restarted, self.auth("admin-fake"))
        self.assertEqual([address["id"] for address in item["availableAddresses"]], ["coffee-bihar", "coffee-bihar-other"])
        self.assertEqual(item["allocationInventory"]["states"], expected_states)
        self.assertEqual(item["inventory"]["unallocatedStock"], 100)
        bulk = self.client.put("/api/products/coffee/allocations", headers=self.admin, json={
            "coffee-up": {"stock": 700, "expectedStock": 700, "availability": "available", "expectedAvailability": "out_of_stock"},
            "coffee-bihar-other": {"stock": 200, "expectedStock": 200, "availability": "out_of_stock",
                                   "expectedAvailability": "available"},
        })
        self.assertEqual(bulk.status_code, 200, bulk.text)
        item = coffee(self.client, self.admin)
        self.assertEqual(item["allocationInventory"], self.client.get(editor_url, headers=self.admin).json())
        self.assertEqual(item["allocationInventory"]["states"], expected_states)
        self.assertEqual(item["availableAddresses"][0]["stock"], 700)

        added = self.client.post("/api/products", headers=self.admin, json={
            "title": "Coffee", "price": 100, "categoryId": "grocery", "stateName": "Puducherry",
            "stock": 0, "parentProductId": "coffee",
        })
        self.assertEqual(added.status_code, 200, added.text)
        location_url = f"/api/products/{added.json()['product']['_id']}"
        item = coffee(self.client, self.admin)
        self.assertEqual(item["allocationInventory"], self.client.get(editor_url, headers=self.admin).json())
        self.assertIn("Puducherry", item["allocationInventory"]["states"])
        updated = self.client.put(location_url, headers=self.admin, json={"stateName": "Chandigarh"})
        self.assertEqual(updated.status_code, 200, updated.text)
        item = coffee(self.client, self.admin)
        self.assertEqual(item["allocationInventory"]["states"], sorted([*expected_states, "Chandigarh"]))
        removed = self.client.delete(location_url, headers=self.admin)
        self.assertEqual(removed.status_code, 200, removed.text)
        item = coffee(self.client, self.admin)
        self.assertEqual(item["allocationInventory"], self.client.get(editor_url, headers=self.admin).json())
        self.assertEqual(item["allocationInventory"]["states"], expected_states)

        duplicate = {"title": "Duplicate", "price": 100, "categoryId": "grocery", "stateName": "Uttar Pradesh",
                     "addressId": str(address_id), "parentProductId": "coffee", "stock": 0}
        result = self.client.post("/api/products", json=duplicate, headers=self.admin)
        self.assertEqual(result.status_code, 409, result.text)
        move = self.client.put("/api/products/coffee-goa", headers=self.admin, json={
            "stateName": "Uttar Pradesh", "city": "Lucknow", "serviceAddress": "42 Test Lane", "postalCode": "226001",
        })
        self.assertEqual(move.status_code, 409, move.text)

    def test_address_edits_serialize_with_other_allocations_and_keep_local_pricing(self):
        self.database.products.insert_many([
            self.product("coffee", "All", 100),
            {**self.product("coffee-bihar", "Bihar", 30, "coffee"), "city": "Patna", "serviceAddress": "10 Test Road"},
            {**self.product("coffee-delhi", "Delhi", 30, "coffee"), "city": "New Delhi",
             "serviceAddress": "4 Sample Street", "price": 110},
        ])

        def save(location):
            return self.client.put(f"/api/products/coffee/allocations/{location}", headers=self.admin, json={
                "stock": 60, "expectedStock": 30, "availability": "available", "expectedAvailability": "available",
            })

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(save, ("coffee-bihar", "coffee-delhi")))
        self.assertEqual(sorted(result.status_code for result in results), [200, 409])
        stocks = self.stock("coffee-bihar", "coffee-delhi")
        self.assertEqual(sorted(stocks), [30, 60])
        for price in (110, 130):
            result = self.client.put("/api/products/coffee", headers=self.admin, json={
                "name": "Roasted Coffee", "description": "New description", "price": price,
            })
            self.assertEqual(result.status_code, 200, result.text)
        for location, expected_price in (("coffee-bihar", 130), ("coffee-delhi", 110)):
            item = self.client.get(f"/api/products/{location}").json()["product"]
            self.assertEqual((item["title"], item["name"], item["description"], item["price"]),
                             ("Roasted Coffee", "Roasted Coffee", "New description", expected_price))
        self.assertEqual(self.stock("coffee-bihar", "coffee-delhi"), stocks)

    def test_admin_photo_update_reaches_linked_locations(self):
        png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XnLkAAAAASUVORK5CYII=")
        files = {"file": ("pixel.png", png, "image/png")}
        endpoint = "/api/products/salt/photo"
        self.assertEqual(self.client.put(endpoint, files=files, headers=self.customer).status_code, 403)
        response = self.client.put(endpoint, files=files, headers=self.admin)
        self.assertEqual(response.status_code, 200, response.text)
        url = response.json()["photo"]["imageUrl"]
        self.assertEqual(self.client.get(url).content, png)
        for product_id in ("salt-bihar", "salt-delhi"):
            product = self.client.get(f"/api/products/{product_id}").json()["product"]
            self.assertEqual(product["imageUrl"], url)
        self.assertEqual(self.client.put(endpoint, data={"imageUrl": ""}, headers=self.admin).status_code, 200)
        self.assertEqual(self.client.get("/api/products/salt-delhi").json()["product"]["imageUrl"], "")

    def test_bulk_confirmation_backups_and_existing_reservations(self):
        self.assertEqual(self.client.get(f"{CORRECTIONS}/preview").status_code, 401)
        self.assertEqual(self.client.get(f"{CORRECTIONS}/preview", headers=self.customer).status_code, 403)
        stale_preview = self.preview()
        self.assertEqual(self.client.post(CORRECTIONS, json=stale_preview, headers=self.customer).status_code, 403)
        self.assertEqual(len(stale_preview["groups"]), 2)
        self.assertEqual(stale_preview["changedLocations"], 4)
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [100, 70, 50])
        self.assertEqual(self.database.inventoryCorrectionBackups.count_documents({}), 0)

        self.assertEqual(self.client.put("/api/products/salt-bihar", json={"stock": 69, "expectedStock": 70}, headers=self.admin).status_code, 200)
        self.assertEqual(self.confirm(stale_preview).status_code, 409)
        self.assertEqual(self.database.inventoryCorrectionBackups.count_documents({}), 0)
        preview = self.preview()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(self.confirm, [preview, preview]))
        for result in results:
            self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(results[0].json(), results[1].json())
        self.assertEqual(self.database.inventoryCorrectionBackups.count_documents({}), 1)
        backup = self.database.inventoryCorrectionBackups.find_one({"_id": results[0].json()["backupId"]})
        self.assertEqual(backup["confirmedBy"], "admin-fake")
        self.assertEqual(backup["inventory"], preview["groups"])
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi", "tea", "tea-bihar", "tea-delhi"), [100, 58, 42, 7, 4, 3])
        self.assertEqual(self.stock("rice", "rice-bihar", "rice-delhi"), [9, 0, 3])
        self.assertEqual(self.preview()["changedLocations"], 0)
        self.assertEqual(self.database.orders.find_one({"_id": "existing-order"}), self.reserved_order)
        for original in self.original_products:
            stored = self.database.products.find_one({"_id": original["_id"]})
            self.assertEqual({key: stored[key] for key in original if key != "stock"}, {key: original[key] for key in original if key != "stock"})

        admin_products = self.client.get("/api/orders/stats/available", headers=self.admin).json()["products"]
        by_id = {product["id"]: product for product in admin_products}
        self.assertEqual(by_id["salt"]["inventory"]["unallocatedStock"], 0)
        self.assertFalse(by_id["salt"]["inventory"]["needsCorrection"])
        self.assertEqual(by_id["tea-bihar"]["availability"], "unavailable")
        self.assertEqual(by_id["rice-bihar"]["availability"], "out_of_stock")
        self.assertEqual(self.client.get("/api/orders/stats", headers=self.admin).json()["stats"]["totalInventory"], 116)
        salt_delhi = self.client.get("/api/products/salt", params={"stateName": "Delhi"}).json()["product"]
        self.assertEqual((salt_delhi["availability"], salt_delhi["availableStock"]), ("available", 42))

        self.assertEqual(self.client.put("/api/products/salt/allocations", json={"salt-bihar": {"stock": 59, "expectedStock": 58}}, headers=self.admin).status_code, 409)
        self.assertEqual(self.client.put("/api/products/salt", json={"stock": 99, "expectedStock": 100}, headers=self.admin).status_code, 409)
        for _ in range(2):
            cancelled = self.client.patch("/api/orders/existing-order/status", json={"status": "cancelled"}, headers=self.customer)
            self.assertEqual(cancelled.status_code, 200, cancelled.text)
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [102, 60, 42])

        checkout = {
            "cartItems": [{"id": "salt", "title": "Salt", "quantity": 42, "price": 100}],
            "selectedAddress": {"id": "delivery-delhi"}, "grandTotal": 4200, "itemTotal": 4200, "deliveryFee": 0,
            "checkoutRequestId": "inventory-correction-checkout",
        }
        for _ in range(2):
            placed = self.client.post("/api/orders", json=checkout, headers=self.customer)
            self.assertEqual(placed.status_code, 200, placed.text)
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [60, 60, 0])
        delhi = self.client.get("/api/products/salt-delhi", params={"stateName": "Delhi"}).json()["product"]
        self.assertEqual(delhi["availability"], "out_of_stock")
        self.assertEqual(delhi["availableStock"], 0)
        checkout["checkoutRequestId"] = "inventory-correction-sold-out"
        self.assertEqual(self.client.post("/api/orders", json=checkout, headers=self.customer).status_code, 409)

    def test_equal_distribution_and_followup_manual_allocation(self):
        preview = self.preview(mode="equal", masterId="rice")
        self.assertEqual(self.stock("rice", "rice-bihar", "rice-delhi"), [9, 0, 3])
        result = self.confirm(preview)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(self.stock("rice", "rice-bihar", "rice-delhi"), [9, 5, 4])
        self.assertEqual(self.preview(mode="equal", masterId="rice")["changedLocations"], 0)
        request = {"rice-bihar": {"stock": 4, "expectedStock": 5}, "rice-delhi": {"stock": 5, "expectedStock": 4}}
        result = self.client.put("/api/products/rice/allocations", json=request, headers=self.admin)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(self.stock("rice", "rice-bihar", "rice-delhi"), [9, 4, 5])

    def test_edit_allocations_saves_total_and_locations_together(self):
        endpoint = "/api/products/salt/allocations"
        self.database.products.update_one({"_id": "salt-bihar"}, {"$set": {"stock": 1200}})
        self.database.products.update_one({"_id": "salt-delhi"}, {"$set": {"stock": 600}})
        self.assertEqual(self.client.get(endpoint, headers=self.customer).status_code, 403)
        snapshot = self.client.get(endpoint, headers=self.admin)
        self.assertEqual(snapshot.status_code, 200, snapshot.text)
        self.assertEqual(snapshot.headers["cache-control"], "no-store")
        self.assertEqual(snapshot.json()["totalStock"], 100)
        self.assertEqual(sum(row["stock"] for row in snapshot.json()["locations"]), 1800)

        request = {
            "totalStock": 100, "expectedTotalStock": 100,
            "allocations": {"salt-bihar": {"stock": 1200, "expectedStock": 1200}, "salt-delhi": {"stock": 600, "expectedStock": 600}},
        }
        self.assertEqual(self.client.put(endpoint, json=request, headers=self.customer).status_code, 403)
        rejected = self.client.put(endpoint, json=request, headers=self.admin)
        self.assertEqual(rejected.status_code, 409, rejected.text)
        self.assertEqual(rejected.json()["detail"], products.ALLOCATION_LIMIT_ERROR)
        for invalid in (-1, 1.5, "", "2000", True):
            self.assertEqual(self.client.put(endpoint, json={**request, "totalStock": invalid}, headers=self.admin).status_code, 422)
            invalid_locations = {**request["allocations"], "salt-delhi": {"stock": invalid, "expectedStock": 600}}
            self.assertEqual(self.client.put(endpoint, json={**request, "allocations": invalid_locations}, headers=self.admin).status_code, 422)
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [100, 1200, 600])

        request["totalStock"] = 2000
        result = self.client.put(endpoint, json=request, headers=self.admin)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json(), {"success": True, "totalStock": 2000, "allocatedStock": 1800, "unallocatedStock": 200})
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [2000, 1200, 600])

        request.update(totalStock=100, expectedTotalStock=2000)
        request["allocations"]["salt-bihar"]["stock"] = 96
        request["allocations"]["salt-delhi"]["stock"] = 0
        result = self.client.put(endpoint, json=request, headers=self.admin)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()["unallocatedStock"], 4)
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [100, 96, 0])
        self.assertEqual(self.database.products.count_documents({}), len(self.original_products))
        for original in self.original_products:
            current = self.database.products.find_one({"_id": original["_id"]})
            self.assertEqual({key: current[key] for key in original if key != "stock"}, {key: original[key] for key in original if key != "stock"})

        for state, count, availability in (("Bihar", 96, "available"), ("Delhi", 0, "out_of_stock"), ("All", 100, "available")):
            item = self.client.get("/api/products/salt", params={"stateName": state}).json()["product"]
            self.assertEqual((item["stock"], item["availableStock"], item["availability"]), (100, count, availability))
        stock_at_address = self.client.get("/api/orders/stock", params={"productId": "salt", "addressId": "delivery-delhi"}, headers=self.customer)
        self.assertEqual(stock_at_address.json()["limits"], {"salt": 0})
        self.assertEqual(self.client.get("/api/orders/stock", params={"productId": "salt", "addressId": "delivery-delhi"}, headers=self.admin).status_code, 404)

    def test_open_allocations_reject_order_deductions_from_untouched_location(self):
        endpoint = "/api/products/salt/allocations"
        setup_update = {"totalStock": 150, "expectedTotalStock": 100, "allocations": {
            "salt-bihar": {"stock": 70, "expectedStock": 70}, "salt-delhi": {"stock": 50, "expectedStock": 50},
        }}
        self.assertEqual(self.client.put(endpoint, json=setup_update, headers=self.admin).status_code, 200)
        request = {**setup_update, "totalStock": 151, "expectedTotalStock": 150}
        checkout = {
            "cartItems": [{"id": "salt", "title": "Salt", "quantity": 2, "price": 100}],
            "selectedAddress": {"id": "delivery-delhi"}, "grandTotal": 200, "itemTotal": 200, "deliveryFee": 0,
            "checkoutRequestId": "inventory-edit-concurrent-checkout",
        }
        for _ in range(2):
            result = self.client.post("/api/orders", json=checkout, headers=self.customer)
            self.assertEqual(result.status_code, 200, result.text)
        stale = self.client.put(endpoint, json=request, headers=self.admin)
        self.assertEqual(stale.status_code, 409, stale.text)
        self.assertEqual(stale.json()["detail"], products.STALE_ALLOCATIONS)
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [148, 70, 48])

        def save(total):
            return self.client.put(endpoint, headers=self.admin, json={
                "totalStock": total, "expectedTotalStock": 148, "allocations": {
                    "salt-bihar": {"stock": 71, "expectedStock": 70},
                    "salt-delhi": {"stock": 48, "expectedStock": 48},
                },
            })

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(save, (149, 150)))
        self.assertEqual(sorted(response.status_code for response in responses), [200, 409])
        winner, = [response.json() for response in responses if response.status_code == 200]
        self.assertEqual(self.stock("salt", "salt-bihar", "salt-delhi"), [winner["totalStock"], 71, 48])
