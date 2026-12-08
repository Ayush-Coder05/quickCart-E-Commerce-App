import os
from pathlib import Path

from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles


# Files present in the legacy upload directory at the audit. Keep originals for
# provenance review while preventing new distribution of unverified artwork.
LEGACY_REVIEW_REQUIRED = frozenset({
    "073df473dfa34db4aa809ee53c9a7246.jpg",
    "1058bbc8c5c9492d8100d3a6785ea990.jpg",
    "1d0fb009350b45c39017fee34d25a663.jpg",
    "21488ae3b96f4694bebec522c1492cc5.jpg",
    "30b0cc6a97ce41ddbd4fc6b7a220ab02.jpg",
    "36d7852c00d149d88f18953e4625a963.jpg",
    "49dabafd15f746c3b2ff8f483d91ca7b.jpg",
    "4b4555864b4d4f0cb5c1941f918c36d5.jpg",
    "56ffa51f11d94a1c8e0069bb72c6777a.jpg",
    "64d66246cca646b699025eeb82080ee0.jpg",
    "87c3fb5e6c084d7388c33238abaaf9ef.jpg",
    "bc5ef9505f154311b9314cf08b1aaac1.jpg",
    "be4d25d6be4e431084055d65972a9d88.jpg",
    "d1084fe8e1a94aaeb5f9b954ae0cb1f6.jpg",
    "d352654956804982bd048ab3025c98e6.jpg",
    "d84e8a3185914fcfbc021d11952a2223.jpg",
    "df3819f86b374298bb9a8026210fe410.jpg",
    "e77924e554c149e786118ec0818e9e3c.jpg",
    "eb8ebfcc5de34055bcb075d71a8ede26.jpg",
    "f0bfc4c45d624e599fb943397a9613d9.jpg",
})


class CatalogMediaFiles(StaticFiles):
    def __init__(self, directory: str):
        super().__init__(directory=directory)
        self.approved = {
            name.strip().lower()
            for name in os.getenv("QUICKCART_APPROVED_LEGACY_MEDIA", "").split(",")
            if name.strip()
        }

    async def get_response(self, path, scope):
        filename = Path(path).name.lower()
        if filename in LEGACY_REVIEW_REQUIRED and filename not in self.approved:
            raise HTTPException(status_code=404, headers={"Cache-Control": "no-store"})
        return await super().get_response(path, scope)
