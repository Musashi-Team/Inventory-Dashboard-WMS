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
- `js/feature-operations.js` — interactive Purchase Requisition (PR), Maintenance Plan, and Employee master-data modals persisted in `localStorage`
- `js/machine-reliability.js` — loads the `Callsystem_Reliability` workbook sheet for Machine Reliability and Call System Monitoring views
- `js/usage-trends.js` — daily, weekly, monthly, and yearly net-usage charts
- `js/inventory-analytics.js` — demo inventory-aging, movement-classification, and stock-balance charts
- `js/api.js` — data access boundary; currently serves local dummy data
- `js/language.js` and `js/theme.js` — persisted language (`EN`/`ID`) and theme (`light`/`dark`) preferences
- `assets/images/` — dashboard brand image
- `Data_dashboard.xlsx` — sample reference workbook

The deterministic demo contains 120 materials across 240 material/plant/storage-location rows (2 plants and 1 warehouse), linked goods movement rows, an MB52 snapshot, and simulated purchase orders. Inventory snapshot quantities reconcile to opening stock plus signed movements; 102/202 reversals offset their source transactions. Open purchase orders do not add stock, and maintenance requests do not deduct it.

The dashboard includes:

- **Overview & Stock Rules** — KPI cards, stock health/aging/movement/usage/category charts, Critical & Low Stock watchlist, and a side-by-side Stock Rules & Checklist settings modal (`Rule Aktif Tersimpan`). Aging and movement analyses are explicitly marked DEMO; receipt lots with unknown opening-stock ages are excluded from aging buckets.
- **Good Movements** — inventory movement and historical stock-balance trend with plant, warehouse, material, and period filters. GR/GI reversals offset their source movement, stock balances start from opening stock, and quantities remain separated by unit of measure.
- **Usage Analytics** — period-based net-usage trends (`daily`, `weekly`, `monthly`, `yearly`), YoY comparison, top frequent/consumed materials, and plant comparisons with dark-mode-aware Chart.js styling.
- **Purchasing & Maintenance Needs** — paginated PO & maintenance request tables plus local PR creation (`Add PR`), Maintenance Plan scheduling/material reservation (`Add Plan`), and Employee master data (`Employees`).
- **Machine Reliability & Call System Monitoring** — monthly Call System aggregates, machine master, and April worst-machine summary are loaded from `Data_dashboard.xlsx`; individual Call System incident history remains empty unless individual call records are supplied. The reliability loader is isolated in `js/machine-reliability.js` so it can be replaced with an agreed backend/API source when one exists.
- **Notifications** — categorized read/unread notifications with unread badge indicator, category and read-status filters, per-item read/unread toggle, `Mark all read`, `Mark all unread`, selective/bulk delete, and `Restore notifications`.
- **Responsive & Theme Support** — persistent sidebar at `>= 1024px`, collapsible topbar controls (`Filters`) below `1440px`, backdrop click-to-close on modals, English/Indonesian translation toggle, Excel export via SheetJS, and light/dark mode. All tables and operations run locally in the browser; no real SAP data or direct SAP integration is used.

When the backend is ready, replace the data source in `js/api.js` with the agreed backend API calls. Do not connect this frontend directly to SAP.
