from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

from starlette.exceptions import HTTPException

from utils.catalog_media import CatalogMediaFiles


class CatalogMediaTests(IsolatedAsyncioTestCase):
    legacy = "d84e8a3185914fcfbc021d11952a2223.jpg"
    scope = {"method": "GET", "headers": []}

    def files(self, approved: str):
        directory = Path(self.enterContext(TemporaryDirectory()))
        (directory / self.legacy).write_bytes(b"legacy")
        (directory / "new.jpg").write_bytes(b"new")
        with patch.dict("os.environ", {"QUICKCART_APPROVED_LEGACY_MEDIA": approved}):
            return CatalogMediaFiles(str(directory))

    async def test_review_required_upload_is_unavailable_by_default(self):
        files = self.files("")
        with self.assertRaises(HTTPException) as error:
            await files.get_response(self.legacy, self.scope)
        self.assertEqual(error.exception.status_code, 404)
        self.assertEqual(error.exception.headers["Cache-Control"], "no-store")
        response = await files.get_response("new.jpg", self.scope)
        self.assertEqual(Path(response.path).read_bytes(), b"new")

    async def test_verified_upload_can_keep_its_original_url(self):
        files = self.files(self.legacy)
        response = await files.get_response(self.legacy, self.scope)
        self.assertEqual(Path(response.path).read_bytes(), b"legacy")
