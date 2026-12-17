# Design System & UI Architecture — Inventory Monitoring Dashboard (WMS)

Dokumen ini mendeskripsikan sistem desain (_design system_), struktur tata letak, palet warna, tipografi, komponen UI, dan aturan responsif yang digunakan pada aplikasi **Inventory Monitoring Warehouse (Musashi)** saat ini.

---

## 1. Gambaran Umum, Design Read & Dials

- **Design Read**: _Industrial WMS operations dashboard for warehouse and maintenance teams, in a high-contrast tabular utility style, dial `ENERGY 1 / RHYTHM 2 / MOTION 1`._
- **Dial: ENERGY 1 / RHYTHM 2 / MOTION 1**:
  - `ENERGY 1` (Calm): Operasional gudang memprioritaskan keterbacaan angka dan alert stok kritis tanpa dekorasi berlebih.
  - `RHYTHM 2` (Balanced): Grid KPI seragam untuk pemindaian cepat, diselingi variasi panel analitik (Candlestick/Line/Doughnut) dan tabel watchlist.
  - `MOTION 1` (Subtle): Hanya hover/focus state dan transisi drawer/modal yang fungsional (patuh `prefers-reduced-motion`).
- **Tema Utama**: Industrial Warehouse Dashboard (bersih, kontras tinggi, berfokus pada keterbacaan data dan angka tabular).
- **Mode Tampilan**: Mendukung **Light Mode** (default, tersimpan di `localStorage` via `inventoryTheme`) dan **Dark Mode** (`body.dark-mode` diaktifkan lewat tombol `#themeToggleBtn`).
- **Bahasa**: Mendukung **ENG** dan **IND** melalui tombol `#languageToggleBtn`.
- **Styling Stack**:
  - [css/style.css](css/style.css): Precompiled Tailwind CSS v3.4.19 + `@font-face` Inter.
  - [css/responsive.css](css/responsive.css): Override Dark Mode, layout responsif, aksesibilitas (`cursor: pointer`, `:focus-visible`, target sentuh 44px, `prefers-reduced-motion`), dan komponen kustom.
  - [css/inventory-summary.css](css/inventory-summary.css): Gaya khusus untuk `.summary-interactive-card` dan modal `#inventorySummaryModal`.
- **Ikonografi (R-04)**: Kombinasi inline SVG (untuk kontrol shell header/navigasi inti agar render instan tanpa ketergantungan runtime) dan [Lucide Icons](js/vendor/lucide.min.js) (`data-lucide="..."`) untuk aksi operasional & analitik (stroke 2px konsisten pada 14–20px).
- **Visualisasi Data**: [Chart.js](js/vendor/chart.umd.min.js) serta Canvas 2D kustom (untuk Candlestick Chart pada _Lead Time Trend_).

---

## 2. Palet Warna (Color Tokens)

### A. Brand & Aksen Utama

| Token / Penggunaan               | Light Mode              | Dark Mode                    |
| -------------------------------- | ----------------------- | ---------------------------- |
| **Primary Brand / Active State** | `#D62828` (Musashi Red) | `#D62828`                    |
| **Primary Hover**                | `#991B1B`               | `#991B1B`                    |
| **Primary Soft Surface**         | `#FEF2F2`               | `#FEF2F2` / subtle dark tint |
| **Primary Soft Border**          | `#FECACA`               | —                            |

### B. Permukaan & Teks (Surface & Typography)

| Token / Penggunaan                      | Light Mode                   | Dark Mode (`body.dark-mode`) |
| --------------------------------------- | ---------------------------- | ---------------------------- |
| **App Background**                      | `#F8F9FA`                    | `#111827`                    |
| **Card / Header / Sidebar Surface**     | `#FFFFFF`                    | `#1F2937`                    |
| **Subtle Surface / Input / Table Head** | `#F8F9FA` / `#F3F4F6`        | `#111827` / `#1F2937`        |
| **Border Default**                      | `#E5E7EB`                    | `#374151`                    |
| **Text Primary**                        | `#1F2937`                    | `#F9FAFB`                    |
| **Text Secondary**                      | `#374151`                    | `#E5E7EB`                    |
| **Text Muted / Label**                  | `#6B7280` (WCAG AA >= 4.5:1) | `#E5E7EB` / `#CBD5E1`        |

### C. Warna Status & Semantik

| Status                                     | Warna Teks / Stroke               | Warna Latar Badge / Fill |
| ------------------------------------------ | --------------------------------- | ------------------------ |
| **Normal / Standard / Short / Rising**     | `#166534` / `#22C55E`             | `#DCFCE7` / `#F0FDF4`    |
| **Critical / Overdue / Special / Falling** | `#DC2626` / `#D62828` / `#991B1B` | `#FEE2E2` / `#FEF2F2`    |
| **Low / Approaching Due / Warning**        | `#92400E` / `#F59E0B`             | `#FEF3C7`                |
| **Neutral / Inactive / Secondary**         | `#374151` / `#6B7280`             | `#F3F4F6` / `#9CA3AF`    |

---

## 3. Tipografi (R-06)

- **Font Family**: `'Inter', system-ui, -apple-system, sans-serif` (dimuat lokal dari `fonts/Inter-VariableFont_opsz,wght.ttf`, weight `100–900`). Dipilih karena _x-height_ tinggi dan dukungan `tabular-nums` yang menjaga kolom angka stok, lead time, dan kode SAP tetap sejajar secara vertikal.
- **Monospace**: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` untuk nomor PR/PO dan kode dokumen agar karakter mirip (`0`/`O`, `1`/`l`) mudah dibedakan operator gudang.
- **Label Uppercase Mikro (`text-[10px]` / `text-[11px] uppercase tracking-wider`)**: Dipakai khusus sebagai header kolom tabel dan label field form yang padat agar kontras dengan nilai data di bawahnya.
- **Skala Tipografi**:
  - **KPI Angka Utama**: `text-2xl sm:text-3xl font-extrabold tabular-nums` (24px–30px, `tabular-nums` agar kolom angka sejajar).
  - **KPI Card Kecil / Sub-metrik**: `text-xl font-extrabold tabular-nums` (20px).
  - **Judul Section / Card**: `text-sm font-bold` (14px).
  - **Subjudul / Deskripsi Card**: `text-xs` (12px).
  - **Label Form / Uppercase Header**: `text-[10px] font-bold uppercase tracking-wider` (10px).
  - **Badge / Legend / Caption**: `text-[10px]` – `text-[11px]`.

---

## 4. Struktur Tata Letak (Layout Architecture)

```text
+-----------------------------------------------------------------------+
| Sticky Top Header (#topAppHeader) — max-w-[1600px]                    |
| [Logo Musashi + Title]   [Plant Filter] [ENG/IND] [Bell] [Theme]      |
| [Demo badge + Info]      [Last Refresh / Next] [Settings] [Export]    |
+-------------------+---------------------------------------------------+
| Sticky Sidebar    | Main Content (.dashboard-main)                    |
| (#sidebarDrawer)  | max-w-[1600px] container, padding p-4 sm:p-6      |
| w-60 (240px)      |                                                   |
| - Overview        |  - Scope & Reset Filter Bar                       |
| - Inv. Monitoring |  - Active View Section (data-view="...")          |
| - Usage Analytics |                                                   |
| - Material Details|                                                   |
| - Goods Movements |                                                   |
| - Purchasing      |                                                   |
| - Maintenance     |                                                   |
| - Call System     |                                                   |
| - Mat. Classif.   |                                                   |
+-------------------+---------------------------------------------------+
```

- **Max Container Width**: `max-w-[1600px] mx-auto`.
- **Top Header**: `sticky top-0 z-30`, latar `bg-white/95` dengan border bawah `#E5E7EB`.
- **Sidebar**:
  - Desktop (`>= 1440px` pada `style.css` / `lg:`): `sticky top-[104px] w-60 h-[calc(100vh-104px)]`.
  - Mobile/Tablet (`< 1440px`): Drawer geser (`fixed left-0 -translate-x-full` -> terbuka dengan backdrop `#1F2937/35`).
- **Footer Landmark**: `<footer>` di bagian bawah shell (`Inventory Monitoring Warehouse (WMS)` · `Local Demo Workspace`).
- **Navigasi 9 View**:
  1. `overview` — **Overview**
  2. `monitoring` — **Inventory Monitoring**
  3. `analytics` — **Usage Analytics**
  4. `details` — **Material Details**
  5. `movements` — **Goods Movements**
  6. `purchasing` — **Purchasing**
  7. `maintenance` — **Maintenance Needs**
  8. `callSystem` — **Call System Monitoring**
  9. `materials` — **Material Classification**

---

## 5. Komponen UI Utama

### A. Summary KPI Cards (`.summary-interactive-card`)

- **Bentuk**: `rounded-lg border border-[#E5E7EB] p-3.5 sm:p-4` tanpa kotak ikon dekoratif. Kartu interaktif menggunakan elemen `<button type="button">` native.
- **Hierarki Visual**:
  - **Total Materials (Statis)**: `bg-[#F8F9FA]` sebagai angka referensi non-interaktif.
  - **Critical Stock / Low Items / Normal Stock (Status)**: Aksen garis kiri `border-l-4` (`#D62828` untuk _Critical_, `#F59E0B` pada `bg-[#F3F4F6]` untuk _Low_, `#166534` untuk _Normal_).
  - **Inventory Records, Re-Order Level, Re-Order Quantity, Lead Time**: Kartu drill-down interaktif (`bg-white`) menuju `#inventorySummaryModal` (card _Lead Time_ menampilkan ikon `clock` inline di label dan nilai `Analytics`).
- **Interaksi**: Hover mengangkat kartu (`translateY(-2px)`) dengan shadow halus; fokus keyboard menggunakan `:focus-visible` outline `#D62828` (`#F87171` di dark mode).

### B. Panel Analitik & Grafik (`.wms-panel`)

- **Bentuk**: `.wms-panel bg-white rounded-lg border border-[#E5E7EB] p-4` / `p-5` dengan garis struktural atas `border-top: 2px solid #1F2937` (`#4B5563` di dark mode).
- **Tata Letak Overview**: `Stock Health Distribution` dan `Monthly Material Usage` berpasangan 2 kolom (`lg:grid-cols-2`), diikuti `Inventory Aging & Movement Analysis` selebar penuh dan tabel _Watchlist_ di bawahnya.
- **Header Panel**: Judul (`text-sm font-bold`) + subjudul (`text-xs text-[#6B7280]`), dengan kontrol filter/tombol di kanan atas (`flex-wrap justify-between`).
- **Canvas Wrapper**: Setiap `<canvas>` Chart.js dibungkus `<div class="relative ...">` dengan tinggi terukur (mis. `min-h-[240px]`, `h-[260px]`, `h-[280px]`, atau `clamp(...)`) agar tidak memicu _ResizeObserver loop_.

### C. Lead Time Trend & Dynamic Classification (`#lead-time-trend`)

- **KPI Row (`#leadTimeKpis`)**: 6 tombol KPI (_Average Actual_, _Average Running_, _Completed PR_, _Outstanding PR_, _Long Lead Materials_, _Delayed PR_) dalam grid adaptif (2 / 3 / 6 kolom).
- **Filter & Toolbar**:
  - 6 filter (_Plant_, _Material_, _Classification_, _Supplier_, _Start Date_, _End Date_) dalam `.lead-time-filter-grid` (1 / 3 / 6 kolom).
  - Toggle tipe chart (_Candlestick_, _Line_, _Area_), timeframe (_1D_, _1W_, _1M_, _3M_, _1Y_, _ALL_), dan kontrol zoom (`-`, `+`, `Reset`).
  - Status aktif tombol menggunakan `border-[#D62828] bg-[#FEF2F2] text-[#991B1B] font-bold`.
- **Chart Area (`.lead-time-chart-wrap`)**: Tinggi adaptif `clamp(220px, 34vh, 320px)`. Candlestick digambar langsung pada Canvas 2D dengan _ResizeObserver_ agar otomatis menyesuaikan ukuran saat tab dibuka/di-resize.
- **Panel Bawah (`.lead-time-bottom-grid`)**:
  - Kiri (2fr pada `>= 1100px`): **Running PR Monitor** dengan input pencarian dan tabel scrollable (`max-height: clamp(220px, 32vh, 320px)`).
  - Kanan (1fr pada `>= 1100px`): **Dynamic Classification** dengan ringkasan _Standard_ (`#166534`) vs _Special_ (`#D62828`) dan Doughnut Chart (`leadTimeMatrixChart`) dalam `.lead-time-matrix-wrap` (`clamp(180px, 26vh, 230px)`).

### D. Tabel Data & Watchlist

- **Wrapper**: `.table-scroll-wrapper` dengan header `bg-[#F8F9FA] text-[10px] uppercase text-[#6B7280]` dan pemisah baris `divide-y divide-[#E5E7EB]`.
- **Row Hover**: `hover:bg-[#F8F9FA]` (Light) / `#374151` (Dark).

### E. Modal Dialog

- Backdrop gelap semi-transparan dengan panel `bg-white rounded-2xl border border-[#E5E7EB]` dan `max-h-[90vh]` / `max-h-[92vh]`.
- Modal utama meliputi: `#inventorySummaryModal`, `#stockSettingsModal`, `#exportModal`, `#addPrModal`, `#addPlanModal`, `#planDetailModal`, dan `#employeeModal`.

---

## 6. Breakpoint Responsif

Karena [css/style.css](css/style.css) dikompilasi dengan breakpoint custom (`sm: 640px`, `md: 768px`, `lg: 1440px`, `xl: 1440px`), aturan responsif tambahan untuk ukuran layar laptop standar (`1024px–1366px`) dikelola di [css/responsive.css](css/responsive.css):

- **`< 640px` (Mobile)**: Grid 1–2 kolom, sidebar berupa drawer overlay.
- **`640px – 1023px` (Tablet)**: Grid KPI & filter 2–3 kolom.
- **`>= 1024px` (Laptop / Desktop)**: KPI & filter _Lead Time Trend_ menjadi 6 kolom sejajar.
- **`>= 1100px`**: Panel bawah _Running PR Monitor_ dan _Dynamic Classification_ bersebelahan (2:1).
- **`>= 1440px` (Wide Desktop)**: Sidebar permanen (`lg:sticky`), grid utama `lg:grid-cols-12`.

### F. Skala Radius & Kebijakan Badge

- **Skala Border Radius (R-11)**:
  - `rounded-md` / `rounded-lg` (6–8px): Badge status fungsional (`Demo / Local Data`, `Demo: Simulated SAP data`, tag scope), kartu KPI, panel `.wms-panel`, tombol paginasi, dan kontrol kompak.
  - `rounded-xl` (12px): Input form, tombol aksi utama, dan sub-kontainer.
  - `rounded-2xl` (16px): Modal dialog dan panel view sekunder/empty state.
  - `rounded-full`: Khusus indikator titik status (_status dot_), bukan untuk kartu atau tombol.
- **Kebijakan Badge (R-09)**: Badge hanya dipakai untuk status fungsional nyata (`Demo / Local Data`, `Demo: Simulated SAP data`, dan status stok `Critical`/`Low`/`Normal`) dengan bentuk `rounded-md` tanpa kombinasi kapsul + glow + uppercase dekoratif.

---

## 7. Log Keputusan Visual Satu Baris (R-31)

- **Warna (`#D62828` Musashi Red + Netral Slate)**: Identitas korporat Musashi sekaligus penanda kondisi kritis/stok menipis dengan kontras WCAG AA.
- **Tata Letak (Sticky Header + Sidebar + 9 View)**: Memungkinkan operator berpindah antar modul WMS (monitoring, purchasing, maintenance, call system) tanpa kehilangan filter plant global.
- **Tipografi (`Inter` + `tabular-nums` + Monospace kode)**: Menjamin keterbacaan angka stok dalam tabel padat dan mencegah kesalahan baca nomor PR/PO.
- **Spasi (`p-3.5 sm:p-4` KPI, `space-y-6` antar blok)**: Memisahkan kelompok metrik, grafik, dan tabel secara jelas di layar laptop maupun monitor gudang.
- **Kartu & Hierarki**: Membedakan kartu referensi statis (`#F8F9FA`), alert status (`border-l-4` pada Critical/Low/Normal), kartu drill-down interaktif (`<button>`), dan `.wms-panel` bergaris atas `2px` agar prioritas tindakan langsung terbaca.
- **Ikonografi & Badge**: Inline SVG untuk chrome inti, Lucide 2px untuk aksi domain, dan badge non-kapsul hanya untuk status data/stok yang nyata.
