# QuickCart copyright and brand audit

8 December 2026 · Customer app, admin panel, shared assets, repository sources and dependencies

## Release status

**Commercial publication is blocked pending clearance of the QuickCart name.** An Indian grocery and quick-commerce operator publicly uses QuickCart for related services. PRS India also uses QuickCart for grocery-delivery software. The project name was retained as requested. Have qualified trademark counsel verify registrations, pending applications, marketplace use, priority and related marks in each launch market. Clear the wordmark and device mark together. [QuickCart Commerce India](https://quickcartapp.in/home/system-contact-us) · [PRS India](https://prsindia.in/quickcart-grocery-delivery-app) · [IP India trademark search](https://ipindia.gov.in/trade-marks-before-you-apply-search-existing-trademarks)

## Findings and changes

| Evidence | Resolution |
| --- | --- |
| The previous home screen named Flipkart Minutes in its yellow palette. The product screen called out Flipkart styling and simulated MRP, discounts, review counts, buyer endorsements, delivery times and product imagery. | Replaced the layouts, palette and wording. Product details show catalog price, description, unit, stock status and fulfillment location when those data are present. Removed fake reviews and the decorative image carousel. |
| The project shipped an orange speed-cart illustration, alternate logo art, a screenshot, unused Expo and React starter marks, and catalog JPGs without source records. | Replaced the launcher icon, adaptive and monochrome icons, native splash and web favicon. Added a code-rendered wordmark. Removed 17 redundant or unresolved files from `frontend/assets/images/`, including the three product JPGs and old promotional artwork. |
| The seed data linked to third-party photos at undocumented individual URLs. Some associations showed generic or unrelated items for branded records. | Removed the seed's external product, order and banner image links and its unsupported launch promotions. Existing records use the shared fallback or a permitted photo. New demo seed data starts with no product photos. |
| Local uploads included packaging photos for brands such as Aashirvaad, Tata, Maggi and Surf, unlabelled food imagery and an old login screenshot. Three SHA-256 duplicate pairs were identified. Visual inspection did not establish who took the photos or whether publication rights exist. | All 20 known filenames now return 404 by default, including direct requests to `/uploads/`. Originals and record references were retained for rights review. No watermark or packaging artwork was altered. A verified photograph can keep its existing URL by approving that exact filename. |
| Catalog records could supply arbitrary external images. | Home, search, product details, cart, order tracking, category chips and admin product previews use shared image handling. They accept first-party image endpoints and configured HTTPS supplier hosts, with competitor/CDN and legacy stock-image hosts excluded. The UI shows a project-designed category placeholder for missing, blocked or broken media. |
| The frontend dependency list included an unused Firebase client, retired setup code and unrelated server/document tooling. | Removed the unused packages and stale Firebase configuration. Retained Expo, React Native, the FastAPI/MongoDB service, native permission integrations and the existing payment path. |

Compared public storefronts and product listings for Blinkit, Swiggy Instamart, Flipkart Minutes, Zepto, BigBasket, Amazon Now and JioMart. The comparison covered marks, colour, promotional wording and storefront structure visible in these references. Shopping carts, search, category filters, availability and order timelines were retained as functional patterns. [Blinkit](https://blinkit.com/) · [Swiggy Instamart](https://www.swiggy.com/instamart) · [Flipkart Minutes](https://www.flipkart.com/flipkart-minutes-store) · [Zepto](https://play.google.com/store/apps/details?id=com.zeptoconsumerapp) · [BigBasket](https://www.bigbasket.com/) · [Amazon Now](https://www.aboutamazon.in/news/retail/amazon-now-india-ultra-fast-delivery) · [JioMart](https://www.jiomart.com/)

Reviewed tracked source, dependency manifests, available Git history, bundled assets and local uploads for competitor indicators, provenance and copyright notices. The source contained Expo conventions and explicitly labelled competitor-inspired presentation, with no documented third-party grant for the prior graphics. No copied competitor source was identified from the available evidence. The review cannot establish authorship of undocumented legacy code. Academic materials in `Doc/` and `docs/` are outside the application bundles. The presentation's accessible slide text was searched, while embedded images and academic document rights remain outside commercial distribution.

## Screens changed

| Surface | Change |
| --- | --- |
| Native splash and welcome | Basket-weave mark, dark slate background, serif headline and separate account actions. |
| Sign-in, registration, verification and password reset | Shared responsive form shell, wordmark, new field and button colours. |
| Home, department filters and listings | State-aware shop header, original banner artwork, department chips, responsive two-to-four-column catalog and new product tiles. |
| Search and product details | Updated search rows and fallback illustrations. Product details use a product image, catalog fields, stock status and search, share and cart controls. |
| Cart, checkout and saved addresses | Cohesive colours, safe-area headers and constrained form widths. |
| Order confirmation, history, tracking and support | Confirmation typography and spacing, consistent status treatments, readable timeline and standardized thumbnails. |
| Profile and bottom navigation | Scrollable profile layout and clearer selected-tab treatment. |
| Permissions and state selection | Branded notification and location permission steps, compact layout and manual state selection. The project has no separate notification inbox route. |
| Admin dashboard and management screens | Responsive overview, revised metric cards, shared header and drawer palette, revised product photo previews and imagery guidance. |

## Files modified

- `frontend/brand.ts`, `frontend/app.json`, `frontend/assets/images/`, `frontend/components/Wordmark.tsx`, `frontend/components/ProductImage.tsx` and `frontend/components/MainTabs.tsx` define and apply the identity and shared presentation.
- `frontend/app/` customer routes, `frontend/app/admin/`, `frontend/components/auth/` and `frontend/components/admin/` contain screen and component updates.
- `frontend/services/firestoreService.ts` and `frontend/services/productPhotos.ts` adapt the presentation of existing MongoDB catalog data and remove legacy photo-host rewriting. The historical service name is retained in the codebase.
- `backend/main.py`, `backend/utils/catalog_media.py`, `backend/tests/test_catalog_media.py`, `backend/seed.py` and `frontend/.env.example` update media serving, demo fixtures and verification. `backend/routers/products.py` fixes a missing import that prevented administrators from saving replacement photos. `backend/tests/test_inventory_correction_api.py` covers the photo update and propagation over the existing API.
- `frontend/app/_layout.tsx` preserves the current customer route when a signed-in customer reloads. `frontend/services/notificationService.ts` and `backend/utils/mailer.py` update order-notification and verification-email presentation.
- `frontend/package.json`, `frontend/package-lock.json`, `frontend/utils/firebase.ts` and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) record dependency cleanup and licence findings.

## Verification

| Check | Result |
| --- | --- |
| TypeScript, frontend unit tests and Git whitespace check | Passed. Four frontend unit tests covered order transitions. |
| FastAPI and MongoDB | Passed 18 tests with local MongoDB integration enabled. Covered inventory allocation and correction, checkout idempotency, stock restoration, upload access and photo propagation and removal. An additional API smoke check verified stored-image bytes, authenticated address updates, registration and password reset. OTP tests captured mail locally. |
| Customer browser flows | Opened splash, sign-in, signup, OTP and reset screens. Tested permission steps, manual state selection, category filtering, search, product image loading, cart, Cash on Delivery checkout, confirmation, order history, tracking, cancellation, support UI, profile and address management with test data. |
| Admin browser flows | Tested admin sign-in and dashboard, drawer navigation, product inventory and allocation editor, categories, cities, users, orders, revenue and the data-management screen. |
| Expo export | Android and iOS JavaScript bundles plus the static web export passed with the cleaned dependency tree. The workspace supplied Expo SDK 58.1.1. The requested SDK 57 reference and the installed SDK's versioned documentation were consulted. [SDK 57 reference](https://docs.expo.dev/versions/v57.0.0/) · [SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/) |
| ESLint | The repository-wide check reports 20 errors and 15 warnings, primarily from existing React hook and animation patterns. |
| Native device and production integrations | Android and iOS device runs, production push notifications, live SMTP delivery and real geolocation remain unverified. The support conversation currently uses local storage and simulated replies. |

The functional checks ran on an isolated MongoDB fixture database. Existing application records were preserved.

## Before publication

1. Resolve trademark clearance before creating store listings, buying design or packaging inventory, or distributing builds under QuickCart.
2. Verify rights to each live product photograph, package depiction, category image and campaign. Record the supplier, permission, allowed channels and attribution for each asset. Add exact permitted HTTPS hosts to `EXPO_PUBLIC_APPROVED_MEDIA_HOSTS` when building the app, and use `QUICKCART_APPROVED_LEGACY_MEDIA` for individual verified legacy upload filenames. Both lists are comma-separated and empty by default. Use the existing admin photo workflow to replace other images so the current cross-location synchronization can distribute the replacement.
3. Review MongoDB-managed content, images stored as product photo bytes, unpublished campaigns, catalog copy and any legacy uploads absent from this workspace. Keep archived upload originals out of deployment packages and purge any stale public CDN or proxy copies of withdrawn imagery. Review external destinations for redirects and maintain control over approved hosts.
4. Retain the licence text, attribution and source obligations applicable to the exact release artifacts. Resolve the rights to repository assets and undocumented contributions before public source distribution. [Third-party licence inventory](THIRD_PARTY_LICENSES.md)
5. Run signed Android and iOS builds on physical devices. Test notifications, OTP email, geolocation and any payment methods configured for launch. Cash on Delivery is implemented in the reviewed project. The UPI/card option is a disabled placeholder.
