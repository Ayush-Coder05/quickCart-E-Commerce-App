from unittest import TestCase

from fastapi import HTTPException

from utils.inventory import INSUFFICIENT_STOCK, Inventory, validate_stock
from utils.inventory_corrections import allocate_units, correction_plan


class InventoryTests(TestCase):
    def setUp(self):
        self.master = {"_id": "master", "id": "p_all_salt", "stateName": "All", "stock": 100}
        self.bihar = {"_id": "bihar", "id": "p_bihar_salt", "stateName": "Bihar", "stock": 70}
        self.delhi = {
            "_id": "delhi", "id": "salt-delhi", "parentProductId": "p_all_salt", "stateName": "Delhi",
            "city": "New Delhi", "serviceArea": "110001", "stock": 50,
        }
        self.inventory = Inventory([self.master, self.bihar, self.delhi])

    def test_legacy_overallocation_keeps_counts_and_allows_reductions(self):
        self.assertEqual(self.inventory.summary(self.master)["allocatedStock"], 120)
        self.assertEqual(self.inventory.summary(self.master)["unallocatedStock"], -20)
        self.assertFalse(self.inventory.can_sell(self.bihar))
        self.inventory.validate_allocation(self.bihar, 65)
        for product, proposed in ((self.bihar, 71), (self.master, 99)):
            with self.assertRaises(HTTPException) as error:
                self.inventory.validate_allocation(product, proposed)
            self.assertEqual(error.exception.detail, INSUFFICIENT_STOCK)

    def test_all_product_resolves_to_the_delivery_area(self):
        result = self.inventory.select_location(
            self.master, {"state": "Delhi", "city": "New Delhi", "postalCode": "110001"},
        )
        self.assertEqual(result, self.delhi)
        with self.assertRaises(HTTPException):
            self.inventory.select_location(
                self.master, {"state": "Delhi", "city": "New Delhi", "postalCode": "110002"},
            )

    def test_stock_must_be_a_nonnegative_integer(self):
        self.assertEqual(validate_stock(0), 0)
        for value in (-1, 1.5, True, "1"):
            with self.assertRaises(HTTPException):
                validate_stock(value)

    def test_inventory_warning_is_separate_from_sale_availability(self):
        disabled = {**self.delhi, "availability": "out_of_stock"}
        zero = {"_id": "empty", "stateName": "Bihar", "stock": 0}
        inventory = Inventory([self.master, self.bihar, disabled, zero])
        rows = [dict(product) for product in inventory.products.values()]
        inventory.display(rows)
        self.assertEqual([row["availability"] for row in rows], ["available", "available", "unavailable", "out_of_stock"])
        self.assertTrue(rows[0]["inventory"]["needsCorrection"])
        self.assertEqual(rows[0]["availableStock"], 0)
        self.assertEqual(rows[2]["configuredAvailability"], "out_of_stock")

    def test_equal_distribution_uses_whole_remainder_units(self):
        self.assertEqual(allocate_units(100, [1] * 36), [3] * 28 + [2] * 8)
        self.assertEqual(allocate_units(2, [1, 1, 1]), [1, 1, 0])
        self.assertEqual(allocate_units(0, [50, 50]), [0, 0])

    def test_proportional_correction_uses_linked_products_and_is_repeatable(self):
        unrelated = {"_id": "other", "stateName": "All", "title": "Same salt", "stock": 125}
        inventory = Inventory([self.delhi, unrelated, self.master, self.bihar])
        plan = correction_plan(inventory, "proportional", None)
        self.assertEqual(plan["changedLocations"], 2)
        group, = plan["groups"]
        self.assertEqual((group["id"], group["totalStock"], group["allocatedBefore"], group["allocatedAfter"]), ("master", 100, 120, 100))
        self.assertEqual([(row["id"], row["after"]) for row in group["locations"]], [("bihar", 58), ("delhi", 42)])
        corrected = Inventory([self.master, {**self.bihar, "stock": 58}, {**self.delhi, "stock": 42}, unrelated])
        self.assertEqual(correction_plan(corrected, "proportional", None)["groups"], [])
        equal, = correction_plan(corrected, "equal", "master")["groups"]
        self.assertEqual([row["after"] for row in equal["locations"]], [50, 50])

    def test_bulk_preview_skips_invalid_stock(self):
        inventory = Inventory([self.master, {**self.bihar, "stock": 180}, {**self.delhi, "stock": "20"}])
        plan = correction_plan(inventory, "proportional", None)
        self.assertTrue(inventory.summary(self.master)["needsCorrection"])
        self.assertEqual(plan["manualReviewCount"], 1)
        self.assertEqual(plan["groups"], [])
