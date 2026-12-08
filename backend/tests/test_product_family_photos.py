from datetime import datetime, timedelta, timezone
from unittest import TestCase

from utils.product_photos import apply_effective_photos, index_global_photos


class ProductFamilyPhotoTests(TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.shared = {
            "_id": "all", "id": "p_all_atta", "stateName": "All", "imageUrl": "/shared",
            "photoRevision": "first", "photoUpdatedAt": self.now,
        }
        self.regional = {
            "_id": "bihar", "id": "p_bihar_atta", "stateId": "bihar",
            "price": 270, "stock": 50, "imageUrl": "/regional",
        }

    def apply(self, *products):
        apply_effective_photos(list(products), index_global_photos([self.shared]))

    def test_seeded_ids_match_without_using_display_names(self):
        self.regional["title"] = "Different display title"
        unrelated = {
            "_id": "other", "id": "p_bihar_other", "stateId": "bihar",
            "title": "Different display title", "imageUrl": "/other",
        }
        self.apply(self.regional, unrelated)
        self.assertEqual(self.regional["imageUrl"], "/shared")
        self.assertEqual(self.regional["stock"], 50)
        self.assertEqual(self.regional["price"], 270)
        self.assertEqual(unrelated["imageUrl"], "/other")

    def test_local_override_lasts_until_the_next_all_revision(self):
        self.regional.update(photoBaseRevision="first", photoUpdatedAt=self.now)
        self.apply(self.regional)
        self.assertEqual(self.regional["imageUrl"], "/regional")

        self.shared.update(photoRevision="second", imageUrl="", photoUpdatedAt=self.now + timedelta(seconds=1))
        self.apply(self.regional)
        self.assertEqual(self.regional["imageUrl"], "")

    def test_legacy_local_override_newer_than_the_old_all_photo(self):
        del self.shared["photoRevision"]
        self.regional["photoUpdatedAt"] = self.now + timedelta(seconds=1)
        self.apply(self.regional)
        self.assertEqual(self.regional["imageUrl"], "/regional")

    def test_parent_links_apply_to_city_and_address_records(self):
        city = {
            "_id": "city", "id": "city", "stateName": "All", "city": "Patna",
            "addressId": "sample-address", "parentProductId": "p_all_atta", "imageUrl": "/city",
        }
        self.apply(city)
        self.assertEqual(city["imageUrl"], "/shared")
