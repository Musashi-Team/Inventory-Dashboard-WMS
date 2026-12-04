# Inventory Monitoring Dashboard

Static frontend built with HTML5, CSS3, and browser-native ES modules. No Node.js runtime, frontend build step, backend, or database is required by the demo.

## Run the demo

Open `index.html` with the VS Code Live Server extension, or serve this folder with a static file server configured to exclude hidden files such as `.env`. ES modules require HTTP(S), so opening the page directly with `file://` is not supported.

The page uses CDN-hosted Chart.js, Lucide, and SheetJS for charts, icons, and Excel export. An internet connection is needed for these libraries and the Inter font.

## Frontend structure

- `index.html` — dashboard markup and CDN references
- `css/style.css` — compiled static CSS utilities
- `css/responsive.css` — dashboard-specific and dark-mode styles
- `js/app.js` — browser entry point
- `js/dashboard.js` — dashboard views and interactions
- `js/inventory.js` — inventory normalization, filtering options, and summaries
- `js/dummy-data.js` — deterministic demo inventory records
- `js/sap-data.js` — simulated MB52 snapshot, goods movements, purchasing, material master, maintenance requests, and notifications
- `js/operations.js` — paginated movement, purchasing, maintenance, material classification, and notification views
- `js/usage-trends.js` — daily, weekly, monthly, and yearly net-usage charts
- `js/api.js` — data access boundary; currently serves local dummy data
- `js/language.js` and `js/theme.js` — persisted language and theme preferences
- `assets/images/` — dashboard brand image

The deterministic demo contains 120 materials across 1,200 material/plant/storage-location rows, over 30,000 linked goods movement rows, an MB52 snapshot, and simulated purchase orders. Inventory snapshot quantities reconcile to opening stock plus signed movements; 102/202 reversals offset their source transactions. Open purchase orders do not add stock, and maintenance requests do not deduct it.

The dashboard includes period-based net-usage trends, explicit material group assignments, lifecycle classification, purchasing and daily maintenance monitoring, and categorized read/unread notifications. All new tables are paginated and run locally in the browser; no real SAP data or direct SAP integration is used.

When the backend is ready, replace the data source in `js/api.js` with the agreed backend API calls. Do not connect this frontend directly to SAP.
