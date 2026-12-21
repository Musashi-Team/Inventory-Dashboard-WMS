import { getInventory, getInventoryOptions } from './api.js?v=warehouse-maintenance-1';
import { buildDashboardSummary } from './inventory.js';
import { initializeInventorySummaryModal } from './inventory-summary-modal.js';
import { getSavedLanguage, saveLanguage } from './language.js';
import { getSavedTheme, saveTheme } from './theme.js';

export function initializeDashboard() {

      const STORAGE_STOCK_RULES_KEY = 'sap_dashboard_stock_rules_v1';

      const KNOWN_PLANT_LABELS = {
        'PLT-CKR': 'Plant Cikarang',
        'PLT-KRW': 'Plant Karawang'
      };

      const KNOWN_WAREHOUSE_LABELS = {
        'WH-ATK': 'Warehouse ATK',
        'WH-MNT': 'Warehouse Maintenance',
        'WH-JIG': 'Warehouse Jig',
        'WH-TLS': 'Warehouse Tools',
        'WH-OLI': 'Warehouse Oli'
      };

      const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

      function parseNumberSafe(val) {
        if (typeof val === 'number') return Number.isFinite(val) ? val : null;
        if (typeof val === 'string') {
          const cleaned = val.trim().replace(/,/g, '');
          if (cleaned === '' || !/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;
          const num = Number(cleaned);
          return Number.isFinite(num) ? num : null;
        }
        return null;
      }

      function formatColumnTitle(key) {
        return String(key)
          .replace(/\./g, ' › ')
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/([a-zA-Z])(\d)/g, '$1 $2')
          .replace(/[_-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/\b\w/g, ch => ch.toUpperCase());
      }

      
      function findKeyCaseInsensitive(obj, candidates) {
        const keys = Object.keys(obj);
        const normalize = value => String(value).replace(/[^a-z0-9]/gi, '').toLowerCase();
        for (const candidate of candidates) {
          const normalizedCandidate = normalize(candidate);
          const found = keys.find(k => normalize(k) === normalizedCandidate);
          if (found && obj[found] !== undefined && obj[found] !== null && String(obj[found]).trim() !== '') {
            return obj[found];
          }
        }
        for (const candidate of candidates) {
          const normalizedCandidate = normalize(candidate);
          const found = keys.find(k => normalize(k.split('.').pop()) === normalizedCandidate);
          if (found && obj[found] !== undefined && obj[found] !== null && String(obj[found]).trim() !== '') {
            return obj[found];
          }
        }
        return null;
      }

      function loadSavedStockRules() {
        try {
          const raw = localStorage.getItem(STORAGE_STOCK_RULES_KEY);
          if (!raw) return {};
          const parsed = JSON.parse(raw);
          return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
          return {};
        }
      }

      function saveStockRulesToStorage(rulesObj) {
        try {
          localStorage.setItem(STORAGE_STOCK_RULES_KEY, JSON.stringify(rulesObj));
        } catch (e) {
        }
      }

      function getEffectiveThresholds(record, rulesMap = {}) {
        const catRule = rulesMap[record.materialCategory];
        const curStock = parseNumberSafe(record.currentStock);

        let minStock = parseNumberSafe(record.minimumStock);
        let maxStock = parseNumberSafe(record.maximumStock);
        let normalStock = parseNumberSafe(record.normalStock);
        let reorderLevel = parseNumberSafe(record.reorderLevel);

        let ruleApplied = false;
        if (catRule) {
          ruleApplied = true;
          if (parseNumberSafe(catRule.minStock) !== null) minStock = parseNumberSafe(catRule.minStock);
          if (parseNumberSafe(catRule.maxStock) !== null) maxStock = parseNumberSafe(catRule.maxStock);
          if (parseNumberSafe(catRule.normalStock) !== null) normalStock = parseNumberSafe(catRule.normalStock);
          if (parseNumberSafe(catRule.reorderLevel) !== null) {
            reorderLevel = parseNumberSafe(catRule.reorderLevel);
          } else if (minStock !== null) {
            reorderLevel = Math.floor(minStock * 0.5);
          }
        }

        if (reorderLevel === null && minStock !== null) {
          reorderLevel = Math.floor(minStock * 0.5);
        }

        return {
          currentStock: curStock,
          minStock,
          maxStock,
          normalStock,
          reorderLevel,
          ruleApplied
        };
      }

      const InventoryStatusEngine = {
        evaluate(record, rulesMap = {}) {
          const eff = getEffectiveThresholds(record, rulesMap);
          if (
            eff.currentStock === null ||
            eff.minStock === null ||
            eff.reorderLevel === null
          ) {
            return 'Unclassified';
          }
          if (eff.currentStock <= 0) {
            return 'Out of Stock';
          }
          if (eff.currentStock <= eff.reorderLevel) {
            return 'Critical';
          }
          if (eff.currentStock <= eff.minStock) {
            return 'Low';
          }
          return 'Normal';
        }
      };

      function getRecordStatus(record) {
        const apiStatus = findKeyCaseInsensitive(record._raw || {}, [
          'status', 'stockStatus', 'inventoryStatus'
        ]);
        if (apiStatus !== null) {
          const normalized = String(apiStatus).replace(/[^a-z0-9]/gi, '').toLowerCase();
          if (normalized === 'critical' || normalized === 'criticalstock') return 'Critical';
          if (normalized === 'low' || normalized === 'lowstock') return 'Low';
          if (normalized === 'normal' || normalized === 'instock') return 'Normal';
          if (normalized === 'outofstock') return 'Out of Stock';
        }
        return InventoryStatusEngine.evaluate(record, state.stockRules);
      }

      const state = {
        isConnected: false,
        stockRules: loadSavedStockRules(),
        activeNav: 'overview',
        plantFilter: 'ALL',
        warehouseFilter: 'ALL',
        dynamicColumns: [],
        schemaRoles: { idField: null, nameField: null, categoryField: null, qtyField: null, numericFields: new Set() },
        records: [],
        detailRecords: [],
        watchlistRecords: [],
        totalRecordCount: 0,
        totalPageCount: 1,
        filterOptions: { plants: [], storageLocations: [], categories: [] },
        materialOptions: [],
        dashboardSummary: null,
        statusFieldAvailable: false,
        inventoryRequestSequence: 0,
        tableLoading: false,
        tableSearchTimer: null,
        plantOptionsMap: new Map(),
        warehouseOptionsMap: new Map(),
        tableSearch: '',
        tableStatus: 'ALL',
        tableCategory: 'ALL',
        sortColumn: 'status',
        sortDirection: 'asc',
        tableCacheKey: '',
        tableCacheRecords: null,
        tableRenderFrame: null,
        currentPage: 1,
        pageSize: 20,
        detailSearch: '',
        language: getSavedLanguage(),
        theme: getSavedTheme(),
        analyticsYear: 2026,
        analyticsMonth: 'ALL',
        selectedDetailMaterial: '',
        lastRefreshDate: null,
        nextRefreshDate: null,
        refreshIntervalMs: 10 * 60 * 1000,
        refreshTimerId: null
      };

      const charts = {};
      function formatTimestamp(dateObj) {
        if (!dateObj) return '-';
        const pad = n => String(n).padStart(2, '0');
        return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:${pad(dateObj.getSeconds())} WIB`;
      }

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function applyTheme(theme) {
        state.theme = theme;
        document.body.classList.toggle('dark-mode', theme === 'dark');
        saveTheme(theme);
        document.getElementById('themeIconMoon').classList.toggle('hidden', theme === 'dark');
        document.getElementById('themeIconSun').classList.toggle('hidden', theme !== 'dark');
        const themeLabel = state.language === 'id'
          ? (theme === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap')
          : (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
        document.getElementById('themeToggleBtn').setAttribute('aria-label', themeLabel);
        if (state.isConnected) renderAllViews();
        window.dispatchEvent(new CustomEvent('themechange'));
      }

      const INDONESIAN_TRANSLATIONS = {
        'Inventory Monitoring Warehouse': 'Monitoring Inventori Gudang',
        'Dashboard Inventory Monitoring Warehouse': 'Dashboard Monitoring Inventori Gudang',
        'Connection Status: Connecting...': 'Status Koneksi: Menghubungkan...',
        'Reload Data': 'Muat Ulang Data',
        'Reload Demo Data': 'Muat Ulang Data Demo',
        'Views': 'Tampilan',
        'Overview': 'Ringkasan',
        'Inventory Monitoring': 'Monitoring Inventori',
        'Usage Analytics': 'Analisis Penggunaan',
        'Material Details': 'Detail Material',
        'Goods Movements': 'Pergerakan Barang',
        'Purchasing': 'Pengadaan',
        'Maintenance Needs': 'Kebutuhan Maintenance',
        'Machine Reliability': 'Keandalan Mesin',
        'Call System Monitoring': 'Monitoring Sistem Call',
        'Call System': 'Sistem Call',
        'Monitoring': 'Monitoring',
        'Material Classification': 'Klasifikasi Material',
        'Notifications': 'Notifikasi',
        'Mark all read': 'Tandai semua dibaca',
        'All categories': 'Semua kategori',
        'Read & unread': 'Sudah & belum dibaca',
        'Unread only': 'Belum dibaca',
        'Read only': 'Sudah dibaca',
        'All Material Groups': 'Semua Grup Material',
        'All Lifecycle Statuses': 'Semua Status Siklus Hidup',
        'All Availability': 'Semua Ketersediaan',
        'All Movement Types': 'Semua Jenis Pergerakan',
        'All PROD': 'Semua PROD',
        'All Sections': 'Semua Bagian',
        'All Locations': 'Semua Lokasi',
        'All Makers': 'Semua Maker',
        'Month from': 'Bulan dari',
        'Month to': 'Bulan sampai',
        'Machine Location': 'Lokasi Mesin',
        'Machine Line': 'Lini Mesin',
        'Machine Maker': 'Produsen Mesin',
        'Machine ID': 'ID Mesin',
        'Machine Name': 'Nama Mesin',
        'Machine No': 'Nomor Mesin',
        'Section': 'Bagian',
        'Line': 'Lini',
        'Maker': 'Produsen',
        'PROD': 'PROD',
        'Month': 'Bulan',
        'Reset filters': 'Reset Filter',
        'Reload data': 'Muat Ulang Data',
        'Transaction Dataset': 'Dataset Transaksi',
        'Goods Receipt': 'Penerimaan Barang',
        'Goods Issue': 'Pengeluaran Barang',
        'Movement Type': 'Jenis Pergerakan',
        'Search Transactions': 'Cari Transaksi',
        'Search Purchase Requests': 'Cari Purchase Request',
        'Search Purchasing Records': 'Cari Catatan Pengadaan',
        'Search Requests': 'Cari Permintaan',
        'Search Materials': 'Cari Material',
        'Material Group': 'Grup Material',
        'Main Material': 'Material Utama',
        'Sub-Part': 'Sub-Part',
        'Classification': 'Klasifikasi',
        'Lifecycle Status': 'Status Siklus Hidup',
        'Last Usage Date': 'Tanggal Terakhir Digunakan',
        'Time Since Use': 'Lama Tidak Digunakan',
        'Stock by Unit': 'Stok per Satuan',
        'Goods Movement History': 'Riwayat Pergerakan Barang',
        'Simulated SAP goods receipt (101/102) and goods issue (201/202) documents': 'Dokumen penerimaan barang (101/102) dan pengeluaran barang (201/202) simulasi SAP',
        'Reversal rows are linked to their original material document. Their signed quantities offset the original movement and are not double-counted.': 'Baris pembatalan terhubung ke dokumen material asal. Kuantitas bertanda membalikkan pergerakan asal dan tidak dihitung ganda.',
        'Purchasing Synchronization': 'Sinkronisasi Pengadaan',
        'Total Breakdown': 'Total Frekuensi Breakdown',
        'Total Downtime': 'Total Waktu Breakdown',
        'Total Operating Time': 'Total Waktu Operasional',
        'Total Sparepart Cost': 'Total Biaya Suku Cadang',
        'Breakdown Frequency': 'Frekuensi Breakdown',
        'Breakdown Time': 'Waktu Breakdown',
        'April Machine Summaries': 'Ringkasan Mesin April',
        'Machine Master': 'Master Mesin',
        'Monthly Breakdown Trend': 'Tren Breakdown Bulanan',
        'Breakdown Time by PROD': 'Waktu Breakdown per PROD',
        'Loading Time vs Breakdown Time': 'Waktu Loading vs Waktu Breakdown',
        'Breakdown Frequency by PROD': 'Frekuensi Breakdown per PROD',
        'Loading-time Share (Derived)': 'Porsi Waktu Loading (Turunan)',
        'Derived': 'Turunan',
        'Worst Machine Breakdown (April)': 'Mesin dengan Breakdown Terburuk (April)',
        'April Machine Breakdown Summary': 'Ringkasan Breakdown Mesin April',
        'Monthly Breakdown Summary': 'Ringkasan Breakdown Bulanan',
        'Frequency Breakdown': 'Frekuensi Breakdown',
        'Down Time*': 'Waktu Down*',
        'Breakdown Time*': 'Waktu Breakdown*',
        'Frequency Trouble': 'Frekuensi Gangguan',
        'Type Machine': 'Jenis Mesin',
        'Machine Name / Type': 'Nama / Jenis Mesin',
        'Machine ID / Description': 'ID / Deskripsi Mesin',
        'All Lines': 'Semua Lini',
        'Search Machine ID or name...': 'Cari ID atau nama mesin...',
        'Search Machine No or Type Machine...': 'Cari Nomor atau Jenis Mesin...',
        'Search Machine ID or Type Machine...': 'Cari ID atau Jenis Mesin...',
        'Monthly Call System recap, machine master, and April worst-machine summary.': 'Rekap bulanan Call System, master mesin, dan ringkasan mesin dengan gangguan tertinggi pada April.',
        'Loading Call System reliability data...': 'Memuat data keandalan Call System...',
        'Loading Call System breakdown summary...': 'Memuat ringkasan gangguan Call System...',
        'No individual breakdown call records are included in this source.': 'Sumber data ini tidak memuat catatan panggilan gangguan individual.',
        'The tables below show monthly PROD aggregates and the April worst-machine summary only; they are not incident/ticket history.': 'Tabel berikut hanya menampilkan agregat bulanan PROD dan ringkasan mesin April, bukan riwayat insiden/tiket.',
        'Frequency from monthly recap': 'Frekuensi dari rekap bulanan',
        'Source: Breakdown_Time_min': 'Sumber: Breakdown_Time_min',
        'Dummy proposal; not available in SAP': 'Data usulan dummy; belum tersedia di SAP',
        'Loading time ÷ (loading time + breakdown time); not an SAP reliability measure.': 'Waktu loading ÷ (waktu loading + waktu breakdown); bukan ukuran keandalan SAP.',
        'Monthly Loading_Time_min. Separate master dummy:': 'Total Loading_Time_min bulanan. Data dummy master terpisah:',
        'No monthly data for the current filters.': 'Tidak ada data bulanan untuk filter saat ini.',
        'Master identity fields; dummy operating time/cost are not mixed into monthly totals.': 'Kolom identitas master; waktu operasional/biaya dummy tidak digabung ke total bulanan.',
        'April summary source. “Down Time” is shown as provided; source unit has not been confirmed.': 'Sumber ringkasan April. “Down Time” ditampilkan sesuai sumber; satuannya belum dikonfirmasi.',
        'Joined by Machine ID to the master where available. Down Time is shown without a unit because the source unit is unconfirmed.': 'Data digabung dengan master berdasarkan ID Mesin jika tersedia. Down Time ditampilkan tanpa satuan karena sumber belum mengonfirmasinya.',
        'Down Time is shown without a unit because the source unit is unconfirmed.': 'Down Time ditampilkan tanpa satuan karena sumber belum mengonfirmasinya.',
        'Aggregated by month and PROD; not individual Call System reports.': 'Agregat per bulan dan PROD; bukan laporan individual Call System.',
        'Loading Time (min)': 'Waktu Loading (menit)',
        'Breakdown Time (min)': 'Waktu Breakdown (menit)',
        'Rows': 'Baris',
        'High': 'Tinggi',
        'Open purchase requests remain outside inventory until a goods receipt is posted': 'Purchase request terbuka tidak menambah stok hingga penerimaan barang dicatat',
        'Open Orders': 'Pesanan Terbuka',
        'Overdue': 'Terlambat',
        'Partially Received': 'Diterima Sebagian',
        'Purchasing Status': 'Status Pengadaan',
        'Purchase Request': 'Purchase Request',
        'Type': 'Jenis',
        'Document Number': 'Nomor Dokumen',
        'Supplier / Requester': 'Pemasok / Pemohon',
        'Request / Order Date': 'Tanggal Permintaan / Pemesanan',
        'Required / Expected Date': 'Tanggal Dibutuhkan / Perkiraan',
        'Requested / Ordered Qty': 'Jumlah Diminta / Dipesan',
        'Outstanding / Requested Qty': 'Sisa / Jumlah Diminta',
        'Status': 'Status',
        'Order Date': 'Tanggal Pesan',
        'Expected Delivery': 'Estimasi Kedatangan',
        'Ordered Qty': 'Jumlah Dipesan',
        'Received Qty': 'Jumlah Diterima',
        'Outstanding Qty': 'Sisa Pesanan',
        'Maintenance Requirements for Today': 'Kebutuhan Maintenance Hari Ini',
        'Requests are informational only; stock changes only when a Goods Issue is recorded.': 'Permintaan hanya sebagai informasi; stok berubah setelah Goods Issue dicatat.',
        'Availability': 'Ketersediaan',
        'Required Date': 'Tanggal Dibutuhkan',
        'Required Qty': 'Jumlah Dibutuhkan',
        'Available Stock': 'Stok Tersedia',
        'Projected Remaining': 'Perkiraan Sisa',
        'Request Status': 'Status Permintaan',
        'Requester': 'Pemohon',
        'Material Classification & Sub-Parts': 'Klasifikasi Material & Sub-Part',
        'Groups are assigned explicitly; similar names are never merged automatically.': 'Grup ditetapkan secara eksplisit; nama yang mirip tidak otomatis digabung.',
        'Role': 'Peran',
        'Active': 'Aktif',
        'Inactive': 'Tidak Aktif',
        'Classified': 'Sudah Diklasifikasikan',
        'Available': 'Tersedia',
        'Insufficient Stock': 'Stok Tidak Mencukupi',
        'Ordered': 'Dipesan',
        'Draft': 'Draf',
        'Submitted': 'Diajukan',
        'Approved': 'Disetujui',
        'Rejected': 'Ditolak',
        'Completed': 'Selesai',
        'Processing': 'Diproses',
        'Shipped': 'Dikirim',
        'Received': 'Diterima',
        'Cancelled': 'Dibatalkan',
        'Net Material Usage Trend': 'Tren Penggunaan Bersih Material',
        'Goods issue consumption after reversals, compared with the previous period': 'Penggunaan Goods Issue setelah pembatalan, dibandingkan dengan periode sebelumnya',
        'Period': 'Periode',
        'Daily': 'Harian',
        'Weekly': 'Mingguan',
        'Monthly': 'Bulanan',
        'Yearly': 'Tahunan',
        'Selected period usage': 'Penggunaan periode terpilih',
        'Previous period': 'Periode sebelumnya',
        'Period comparison': 'Perbandingan periode',
        'Last 12 months': '12 bulan terakhir',
        'Last 12 weeks': '12 minggu terakhir',
        'Last 30 days': '30 hari terakhir',
        '12 months': '12 bulan',
        '12 weeks': '12 minggu',
        '30 days': '30 hari',
        'No matching goods movement records.': 'Tidak ada catatan pergerakan barang yang sesuai.',
        'No purchase requests match the current filters.': 'Tidak ada purchase request yang sesuai dengan filter.',
        'No maintenance requests match the current filters.': 'Tidak ada permintaan maintenance yang sesuai dengan filter.',
        'No materials match the current filters.': 'Tidak ada material yang sesuai dengan filter.',
        'No stock locations match the current plant/warehouse scope.': 'Tidak ada lokasi stok yang sesuai dengan cakupan plant/gudang.',
        'Material Document': 'Dokumen Material',
        'Material Doc. Item': 'Item Dokumen Material',
        'Posting Date': 'Tanggal Posting',
        'Supplier': 'Pemasok',
        'Qty in Unit of Entry': 'Jumlah dalam Satuan Input',
        'Qty in Unit': 'Jumlah dalam Satuan',
        'Unit of Entry': 'Satuan Input',
        'Quantity': 'Kuantitas',
        'Document Header Text': 'Teks Header Dokumen',
        'Username': 'Nama Pengguna',
        'Reversal Of': 'Pembatalan Dari',
        'Special Stock': 'Stok Khusus',
        'Reference': 'Referensi',
        'Storage Location': 'Lokasi Penyimpanan',
        'Request ID': 'ID Permintaan',
        'No notifications in this view.': 'Tidak ada notifikasi pada tampilan ini.',
        'Loading notifications...': 'Memuat notifikasi...',
        'Read': 'Dibaca',
        'Unread': 'Belum dibaca',
        'Inventory': 'Inventori',
        'Maintenance': 'Maintenance',
        'Material': 'Material',
        'Transaction': 'Transaksi',
        'Stock is out': 'Stok habis',
        'Stock at reorder level': 'Stok mencapai reorder level',
        'Stock below minimum': 'Stok di bawah minimum',
        'Stock above maximum': 'Stok melebihi maksimum',
        'Purchase request is overdue': 'Purchase request terlambat',
        'Purchase request has not arrived': 'Purchase request belum tiba',
        'Purchase request partially received': 'Purchase request diterima sebagian',
        'Purchase request received': 'Purchase request telah diterima',
        'Maintenance material required today': 'Material dibutuhkan Maintenance hari ini',
        'Maintenance request exceeds stock': 'Permintaan Maintenance melebihi stok',
        'Required material is unavailable': 'Material yang dibutuhkan tidak tersedia',
        'Material needs classification': 'Material perlu diklasifikasikan',
        'Material has no usage history': 'Material tidak memiliki riwayat penggunaan',
        'Material has been inactive': 'Material tidak aktif',
        'New goods receipt': 'Penerimaan barang baru',
        'Goods receipt reversed': 'Penerimaan barang dibatalkan',
        'New goods issue': 'Pengeluaran barang baru',
        'Goods issue reversed': 'Pengeluaran barang dibatalkan',
        'Plant Location': 'Lokasi Plant',
        'All Plants': 'Semua Plant',
        'All Warehouses': 'Semua Gudang',
        'Settings': 'Pengaturan',
        'Export': 'Ekspor',
        'Sync:': 'Sinkronisasi:',
        'Data:': 'Data:',
        'Local demo data': 'Data demo lokal',
        'Loading demo': 'Memuat demo',
        'Loading local dummy data': 'Memuat data dummy lokal',
        'Inventory records': 'Catatan inventori',
        'Search Across All Inventory Fields': 'Cari di Semua Field Inventori',
        'Search all inventory fields...': 'Cari di seluruh field inventori...',
        'Scroll horizontally to view all inventory fields': 'Geser tabel secara horizontal untuk melihat semua field inventori',
        'Multi-Warehouse Inventory Monitoring': 'Monitoring Inventori Multi-Gudang',
        'Column order follows the inventory data fields': 'Urutan kolom mengikuti field data inventori',
        'Current MB52 stock snapshot; column order follows inventory data fields': 'Snapshot stok MB52 saat ini; urutan kolom mengikuti field inventori',
        'Material Master & Inventory Field Inspection': 'Master Material & Pemeriksaan Field Inventori',
        'Inspect stock parameters, inventory attributes, and multi-year consumption': 'Periksa parameter stok, atribut inventori, dan konsumsi beberapa tahun',
        'Storage Locations & Complete Inventory Attributes': 'Lokasi Penyimpanan & Seluruh Atribut Inventori',
        'Exports include inventory columns and row values': 'Ekspor mencakup kolom dan nilai inventori',
        'Filtered Inventory Data (All Inventory Columns + Current Filters)': 'Data Inventori Terfilter (Seluruh Kolom + Filter Aktif)',
        'All Inventory Data (Complete Dataset)': 'Seluruh Data Inventori (Dataset Lengkap)',
        'Last Refresh:': 'Pembaruan Terakhir:',
        'Next: -': 'Berikutnya: -',
        'Reload': 'Muat Ulang',
        'Scope:': 'Cakupan:',
        'Reset Filters': 'Atur Ulang Filter',
        'Total Materials': 'Total Material',
        'Unique material codes': 'Kode material unik',
        'Inventory Records': 'Catatan Inventori',
        'Total rows from API': 'Total baris inventori',
        'Critical Stock': 'Stok Kritis',
        '≤ Reorder Level': '≤ Level Pemesanan Ulang',
        'Low Items': 'Item Stok Rendah',
        'Approaching Min Stock': 'Mendekati Stok Minimum',
        'Normal Stock': 'Stok Normal',
        'Healthy stock levels': 'Tingkat stok sehat',
        'Re-Order Level': 'Level Pemesanan Ulang',
        'Re-Ordel Level': 'Level Pemesanan Ulang',
        'Re-Order Quantity': 'Jumlah Pemesanan Ulang',
        'Lead Time': 'Waktu Tunggu',
        'Stock Health Distribution': 'Distribusi Kondisi Stok',
        'Breakdown of inventory records by threshold status': 'Rincian catatan inventori berdasarkan status batas stok',
        'Warehouse Stock Condition Matrix': 'Matriks Kondisi Stok Gudang',
        'Critical, Low, and Normal material counts by warehouse': 'Jumlah material kritis, rendah, dan normal per gudang',
        'Inventory Aging & Movement Analysis': 'Analisis Umur & Pergerakan Inventori',
        'Remaining receipt-lot age and material movement classification': 'Umur sisa lot penerimaan dan klasifikasi pergerakan material',
        'Storage Aging · materials with remaining receipt quantity': 'Umur Penyimpanan · material dengan sisa kuantitas penerimaan',
        'Movement Classification · material count': 'Klasifikasi Pergerakan · jumlah material',
        'View Details': 'Lihat Detail',
        'Inventory Movement & Stock Balance Trend': 'Tren Pergerakan Inventori & Saldo Stok',
        'Receipts, issues, net movement, and historical closing stock by unit of measure': 'Barang masuk, barang keluar, pergerakan bersih, dan saldo penutupan historis per satuan',
        'Total Goods Receipt': 'Total Barang Masuk',
        'Total Goods Issue': 'Total Barang Keluar',
        'Net Movement': 'Pergerakan Bersih',
        'Current Stock Balance': 'Saldo Stok Saat Ini',
        'Quarterly': 'Triwulanan',
        'Monthly Material Usage': 'Penggunaan Material Bulanan',
        'Current-year inventory usage trend': 'Tren penggunaan inventori tahun ini',
        'Material Category Mix': 'Komposisi Kategori Material',
        'Inventory distribution by category': 'Distribusi inventori berdasarkan kategori',
        'Attention Required: Critical & Low Watchlist': 'Perlu Perhatian: Daftar Stok Kritis & Rendah',
        'Materials at or below Minimum Stock threshold requiring replenishment review': 'Material pada atau di bawah batas stok minimum yang perlu ditinjau untuk pengisian ulang',
        'Full Dynamic Table': 'Tabel Dinamis Lengkap',
        'Plant': 'Plant',
        'Warehouse': 'Gudang',
        'Material Code': 'Kode Material',
        'Material Name': 'Nama Material',
        'Current': 'Saat Ini',
        'Reorder Lvl': 'Level Pemesanan',
        'Min Stock': 'Stok Minimum',
        'Critical': 'Kritis',
        'Low': 'Stok Rendah',
        'Normal': 'Normal',
        'Out of Stock': 'Stok Habis',
        'Unclassified': 'Belum Diklasifikasikan',
        'Stock Status': 'Status Stok',
        'All Statuses': 'Semua Status',
        'Material Category': 'Kategori Material',
        'All Categories': 'Semua Kategori',
        'Geser tabel ke kanan/kiri untuk melihat seluruh field API': 'Geser tabel ke kanan/kiri untuk melihat semua field API',
        'Rows:': 'Baris:',
        'Previous': 'Sebelumnya',
        'Next': 'Berikutnya',
        'Multi-year consumption trends preserved across fiscal years (2024–2026)': 'Tren konsumsi beberapa tahun fiskal (2024–2026)',
        'Fiscal Year': 'Tahun Fiskal',
        '2026 (Current Year)': '2026 (Tahun Ini)',
        '2025 (Archived)': '2025 (Arsip)',
        '2024 (Archived)': '2024 (Arsip)',
        'Month Scope': 'Rentang Bulan',
        'All Months (Full Year)': 'Semua Bulan (Setahun Penuh)',
        'January': 'Januari',
        'February': 'Februari',
        'March': 'Maret',
        'April': 'April',
        'May': 'Mei',
        'June': 'Juni',
        'July': 'Juli',
        'August': 'Agustus',
        'September': 'September',
        'October': 'Oktober',
        'November': 'November',
        'December': 'Desember',
        'Specific Material Code': 'Kode Material Tertentu',
        'All Materials': 'Semua Material',
        'Monthly Material Usage Trend': 'Tren Penggunaan Material Bulanan',
        'Selected year monthly consumption trajectory vs prior year': 'Perbandingan konsumsi bulanan tahun terpilih dengan tahun sebelumnya',
        'Year-over-Year Usage Comparison': 'Perbandingan Penggunaan Tahunan',
        'Preserved annual totals (2024 vs 2025 vs 2026)': 'Total tahunan (2024 vs 2025 vs 2026)',
        'Top 10 Most Frequently Used Materials': '10 Material yang Paling Sering Digunakan',
        'Ranked by active withdrawal frequency & replenishment velocity': 'Diurutkan berdasarkan frekuensi pemakaian dan kecepatan pengisian ulang',
        'Highest Material Consumption (Total Units)': 'Konsumsi Material Tertinggi (Total Unit)',
        'Top materials ranked by cumulative unit volume consumed': 'Material teratas berdasarkan total unit yang digunakan',
        'Consumption by Warehouse': 'Konsumsi per Gudang',
        'Share across detected warehouses': 'Distribusi di seluruh gudang',
        'Consumption by Plant': 'Konsumsi per Plant',
        'Share across detected plants': 'Distribusi di seluruh plant',
        'Monthly Comparison Between Plants': 'Perbandingan Bulanan Antar-Plant',
        'Plant-by-plant monthly consumption curve': 'Kurva konsumsi bulanan setiap plant',
        'Inspect stock parameters, all raw JSON attributes from API, and multi-year consumption': 'Periksa parameter stok, atribut JSON dari API, dan konsumsi beberapa tahun',
        'Search Material': 'Cari Material',
        'Code or name...': 'Kode atau nama...',
        'Select Material / Row': 'Pilih Material / Baris',
        'Material Code / ID': 'Kode Material / ID',
        'Material Description': 'Deskripsi Material',
        'Category': 'Kategori',
        'Combined Available Stock': 'Total Stok Tersedia',
        'Multi-Year Monthly Consumption Profile (2024–2026)': 'Profil Konsumsi Bulanan Beberapa Tahun (2024–2026)',
        'Aggregated usage across visible plants & warehouses for the selected material': 'Total penggunaan material terpilih di plant dan gudang yang terlihat',
        'Stock Rules & Checklist': 'Aturan Stok & Daftar Periksa',
        'Pengaturan Minimal, Max & Normal Stock per Jenis Barang': 'Pengaturan Stok Minimum, Maksimum & Normal per Jenis Barang',
        'Centang jenis barang (Category) yang ingin diatur, tentukan nilai Min/Max/Normal, lalu simpan untuk mengaktifkan status stok.': 'Centang kategori yang ingin diatur, tentukan nilai minimum/maksimum/normal, lalu simpan untuk mengaktifkan status stok.',
        '1. Pilih Jenis Barang (Sistem Ceklis)': '1. Pilih Jenis Barang',
        'Centang Semua': 'Pilih Semua',
        'Hapus Ceklis': 'Hapus Pilihan',
        'Belum ada data inventory.': 'Belum ada data inventori.',
        '2. Atur Nilai Minimal, Max & Normal Stock': '2. Atur Stok Minimum, Maksimum & Normal',
        'Minimal Stock': 'Stok Minimum',
        'Batas bawah stok': 'Batas minimum stok',
        'Max Stock': 'Stok Maksimum',
        'Kapasitas maks stok': 'Kapasitas maksimum stok',
        'Normal Stock (Target)': 'Stok Normal (Target)',
        'Acuan stok normal': 'Acuan untuk stok normal',
        'Reorder / Critical': 'Pemesanan Ulang / Kritis',
        'Opsional (≤ Critical)': 'Opsional (≤ Kritis)',
        'Logika Aktif:': 'Logika Aktif:',
        'Reset Semua Rule': 'Atur Ulang Semua Aturan',
        'Terapkan ke Jenis Barang Tercantang': 'Terapkan ke Kategori Terpilih',
        'Tersimpan otomatis di browser': 'Tersimpan otomatis di browser',
        'Belum ada rule jenis barang yang diaktifkan.': 'Belum ada aturan kategori yang diaktifkan.',
        'Selesai & Perbarui Dashboard': 'Selesai & Perbarui Dashboard',
        'Export Inventory & Usage Report (.xlsx)': 'Ekspor Inventori & Laporan Penggunaan (.xlsx)',
        'Exports preserve all detected API column headers & row values': 'Ekspor mempertahankan semua header kolom API dan nilai baris',
        'Select Report Type': 'Pilih Jenis Laporan',
        'Filtered Inventory Data (All API Columns + Current Filters)': 'Data Inventori Terfilter (Semua Kolom API + Filter Aktif)',
        'All Inventory Data (Complete API Dataset)': 'Semua Data Inventori (Seluruh Dataset API)',
        'Plant-Specific Inventory Report (Respects Plant Filter)': 'Laporan Inventori per Plant (Mengikuti Filter Plant)',
        'Warehouse-Specific Inventory Report (Respects Warehouse Filter)': 'Laporan Inventori per Gudang (Mengikuti Filter Gudang)',
        'Historical Usage Report (2024–2026 Monthly Breakdown)': 'Laporan Penggunaan Historis (Rincian Bulanan 2024–2026)',
        'Material Consumption Ranking Report': 'Laporan Peringkat Konsumsi Material',
        'Active Plant Filter:': 'Filter Plant Aktif:',
        'Active Warehouse Filter:': 'Filter Gudang Aktif:',
        'Data Source:': 'Sumber Data:',
        'Cancel': 'Batal',
        'Download Excel (.xlsx)': 'Unduh Excel (.xlsx)',
        'No matching material': 'Material tidak ditemukan',
        'No Critical or Low Stock items in the current filter scope.': 'Tidak ada item stok kritis atau rendah pada filter ini.',
        'Tidak ada data API yang cocok dengan filter atau kata kunci pencarian.': 'Tidak ada data yang cocok dengan filter atau kata kunci pencarian.',
        'Details': 'Detail',
        'Action': 'Aksi',
        'Loading local data status': 'Memuat status data lokal',
        'Data Unavailable': 'Data Tidak Tersedia',
        'Data Source Unavailable': 'Sumber Data Tidak Tersedia',
        'Current:': 'Saat Ini:',
        'Min:': 'Minimum:',
        'Max:': 'Maksimum:',
        'Normal:': 'Normal:',
        'Lead Time:': 'Waktu Tunggu:',
        'Current Year Usage': 'Penggunaan Tahun Ini',
        'Total Units Consumed': 'Total Unit Digunakan',
        'Withdrawal Frequency (Events)': 'Frekuensi Pengambilan (Kejadian)',
        'Units Consumed': 'Unit Digunakan',
        'Usage': 'Penggunaan',
        'Records': 'Catatan',
        'Record': 'Catatan',
        '2024 Usage': 'Penggunaan 2024',
        '2025 Usage': 'Penggunaan 2025',
        '2026 Usage (YTD)': 'Penggunaan 2026 (Berjalan)',
        'Current year monthly consumption trajectory vs prior year': 'Perbandingan konsumsi bulanan tahun ini dengan tahun sebelumnya',
        'Enter a keyword to search all fields...': 'Masukkan kata kunci untuk mencari semua field...',
        'Searching...': 'Mencari...',
        'Units': 'Unit',
        'Actions': 'Tindakan',
        'Actual and running procurement lead-time monitoring': 'Pemantauan lead time aktual dan pengadaan yang sedang berjalan',
        'Actual Lead Time': 'Lead Time Aktual',
        'Add Maintenance Plan': 'Tambah Rencana Maintenance',
        'Add Material': 'Tambah Material',
        'Add Plan': 'Tambah Rencana',
        'Add PR': 'Tambah PR',
        'Add Purchase Requisition': 'Tambah Purchase Requisition',
        'All': 'Semua',
        'All Employees': 'Semua Karyawan',
        'All Factories': 'Semua Pabrik',
        'All Preparation Statuses': 'Semua Status Persiapan',
        'All Suppliers': 'Semua Pemasok',
        'Analytics': 'Analisis',
        '1 Day Before': '1 Hari Sebelumnya',
        '3 Days Before': '3 Hari Sebelumnya',
        '7 Days Before': '7 Hari Sebelumnya',
        'Assigned Employee': 'Karyawan yang Ditugaskan',
        'Assigned Maintenance Employee': 'Karyawan Maintenance yang Ditugaskan',
        'Attention Required: Critical & Low Stock Watchlist': 'Perlu Perhatian: Daftar Stok Kritis & Rendah',
        'Avg': 'Rata-rata',
        'Breakdown_Time_min': 'Waktu Breakdown (menit)',
        'Calendar': 'Kalender',
        'Choose a schedule to view its details.': 'Pilih jadwal untuk melihat detailnya.',
        'Class': 'Kelas',
        'Close': 'Tutup',
        'Close Add Maintenance Plan dialog': 'Tutup dialog Tambah Rencana Maintenance',
        'Close Add Purchase Requisition dialog': 'Tutup dialog Tambah Purchase Requisition',
        'Close export dialog': 'Tutup dialog ekspor',
        'Close inventory details': 'Tutup detail inventori',
        'Close Maintenance Plan Detail dialog': 'Tutup dialog Detail Rencana Maintenance',
        'Close Master Data Employee dialog': 'Tutup dialog Data Induk Karyawan',
        'Close navigation menu': 'Tutup menu navigasi',
        'Close schedule details': 'Tutup detail jadwal',
        'Close stock settings': 'Tutup pengaturan stok',
        'Create a material request without creating a purchase request.': 'Buat permintaan material tanpa membuat purchase request.',
        'Current Stock > Minimal Stock': 'Stok Saat Ini > Stok Minimum',
        'Current Stock ≤ Minimal Stock': 'Stok Saat Ini ≤ Stok Minimum',
        'Current Stock ≤ Reorder/Critical': 'Stok Saat Ini ≤ Batas Pemesanan Ulang/Kritis',
        'Current Stock': 'Stok Saat Ini',
        'Minimum Stock': 'Stok Minimum',
        'Maximum Stock': 'Stok Maksimum',
        'Reorder Level': 'Level Pemesanan Ulang',
        'Reorder Quantity': 'Jumlah Pemesanan Ulang',
        'Lead Time Days': 'Lead Time (hari)',
        'Storage Location Name': 'Nama Lokasi Penyimpanan',
        'Base Unit Of Measure': 'Satuan Dasar Pengukuran',
        'Unrestricted': 'Stok Bebas Pakai',
        'Subpart': 'Sub-Part',
        'Days Since Last Usage': 'Hari Sejak Penggunaan Terakhir',
        'Usage 2024': 'Penggunaan 2024',
        'Usage 2025': 'Penggunaan 2025',
        'Usage 2026': 'Penggunaan 2026',
        'No': 'Nomor',
        'Usage Frequency': 'Frekuensi Penggunaan',
        'Material Type': 'Jenis Material',
        'Opening Stock': 'Stok Awal',
        'Initial Stock': 'Saldo Awal',
        'Classification Status': 'Status Klasifikasi',
        'Minimum Stock (minimumStock)': 'Stok Minimum (minimumStock)',
        'Maximum Stock (maximumStock)': 'Stok Maksimum (maximumStock)',
        'Usage Frequency (usageFrequency)': 'Frekuensi Penggunaan (usageFrequency)',
        'Material Type (MaterialType)': 'Jenis Material (MaterialType)',
        'Opening Stock (openingStock)': 'Stok Awal (openingStock)',
        'Initial Stock (initialStock)': 'Saldo Awal (initialStock)',
        'Completed PR': 'PR Selesai',
        'Demo Long Lead': 'Demo Lead Time Panjang',
        'Usage Frequency Score': 'Skor Frekuensi Penggunaan',
        '2024 Total Usage': 'Total Penggunaan 2024',
        '2025 Total Usage': 'Total Penggunaan 2025',
        '2026 YTD Usage': 'Penggunaan 2026 (Berjalan)',
        'Custom': 'Kustom',
        'Custom Days Before': 'Jumlah Hari Sebelumnya',
        'Date': 'Tanggal',
        'Days': 'Hari',
        'Delete all': 'Hapus semua',
        'Delete selected': 'Hapus pilihan',
        'Demo / Local Data': 'Demo / Data Lokal',
        'Demo data': 'Data demo',
        'Demo: Simulated SAP data': 'Demo: Data SAP simulasi',
        'Department': 'Departemen',
        'Description': 'Deskripsi',
        'Derived loading-time share gauge': 'Gauge porsi waktu loading turunan',
        'Dynamic Classification': 'Klasifikasi Dinamis',
        'Employee Email': 'Email Karyawan',
        'Employee Name': 'Nama Karyawan',
        'Employees': 'Karyawan',
        'End Date': 'Tanggal Selesai',
        'Estimated': 'Perkiraan',
        'Estimated GR': 'Penerimaan Barang Perkiraan (GR)',
        'Estimated Lead Time': 'Lead Time Perkiraan',
        'Export Filtered (.xlsx)': 'Ekspor Data Terfilter (.xlsx)',
        'Factory': 'Pabrik',
        'Factory 1': 'Pabrik 1',
        'Factory 2': 'Pabrik 2',
        'Factory 3': 'Pabrik 3',
        'Factory Number': 'Nomor Pabrik',
        'Filter by Plant': 'Filter berdasarkan Plant',
        'Filter Machine Master by line': 'Filter Master Mesin berdasarkan line',
        'Filters': 'Filter',
        'Frequency breakdown by month and PROD.': 'Frekuensi gangguan per bulan dan PROD.',
        'Fri': 'Jum',
        'GI Count': 'Jumlah GI',
        'GI rarity is informational; it does not imply material is unnecessary.': 'Kelangkaan GI hanya sebagai informasi; bukan berarti material tidak diperlukan.',
        'Goods movement and historical stock balance trend': 'Tren pergerakan barang dan saldo stok historis',
        'History': 'Riwayat',
        'Inventory aging bar chart': 'Grafik batang umur inventori',
        'Inventory Dashboard': 'Dasbor Inventori',
        'Inventory Details': 'Detail Inventori',
        'Inventory Monitoring Dashboard': 'Dasbor Monitoring Inventori',
        'Movement history or opening/current stock is incomplete or does not reconcile; historical balances are unavailable.': 'Riwayat pergerakan atau stok awal/saat ini tidak lengkap atau tidak sesuai; saldo historis tidak tersedia.',
        'Last GI': 'GI Terakhir',
        'Last updated: -': 'Terakhir diperbarui: -',
        'Lead Time Trend': 'Tren Lead Time',
        'Loading demo data...': 'Memuat data demo...',
        'Loading demo movement history…': 'Memuat riwayat pergerakan demo…',
        'Loading demo receipt and movement history…': 'Memuat riwayat penerimaan dan pergerakan demo…',
        'Loading inventory details...': 'Memuat detail inventori...',
        'Loading the local inventory demo dataset.': 'Memuat dataset demo inventori lokal.',
        'Loading_Time_min monthly total': 'Total bulanan Loading_Time_min',
        'Long Lead': 'Lead Time Panjang',
        'Machine': 'Mesin',
        'Machine breakdown monitoring from the Call System reliability workbook.': 'Pemantauan breakdown mesin dari workbook keandalan Call System.',
        'Machine Number': 'Nomor Mesin',
        'Machine Type': 'Jenis Mesin',
        'Maintenance Calendar': 'Kalender Maintenance',
        'Maintenance Date': 'Tanggal Maintenance',
        'Maintenance Plan Detail': 'Detail Rencana Maintenance',
        'Maintenance Schedules': 'Jadwal Maintenance',
        'Maintenance Title': 'Judul Maintenance',
        'Maintenance views': 'Tampilan maintenance',
        'Mark all unread': 'Tandai semua belum dibaca',
        'Master Data Employee': 'Data Induk Karyawan',
        'Material (optional)': 'Material (opsional)',
        'Material Lead Time Analysis': 'Analisis Lead Time Material',
        'Material Number / Description': 'Nomor Material / Deskripsi',
        'Material Preparation': 'Persiapan Material',
        'Material movement classification bar chart': 'Grafik batang klasifikasi pergerakan material',
        'Max': 'Maksimum',
        'Median': 'Median',
        'Mon': 'Sen',
        'Month and PROD filter monthly KPI/charts. Section, location, and maker filter machine tables where source fields exist; these datasets are not joined to monthly PROD totals.': 'Filter bulan dan PROD memengaruhi KPI/grafik bulanan. Filter bagian, lokasi, dan maker memengaruhi tabel mesin jika kolom tersedia; data tersebut tidak digabung dengan total PROD bulanan.',
        'Monthly maintenance calendar': 'Kalender maintenance bulanan',
        'Monthly recap aggregate': 'Agregat rekap bulanan',
        'Monthly totals in minutes.': 'Total bulanan dalam menit.',
        'Name': 'Nama',
        'Navigation': 'Navigasi',
        'Next month': 'Bulan berikutnya',
        'No completed procurement cycles in the current filters': 'Tidak ada siklus pengadaan selesai pada filter ini.',
        'No completed purchase items in this period.': 'Tidak ada item pembelian yang selesai pada periode ini.',
        'No machine master records match the current filters.': 'Tidak ada data master mesin yang sesuai dengan filter saat ini.',
        'No April machine summaries match the current filters.': 'Tidak ada ringkasan mesin bulan April yang sesuai dengan filter saat ini.',
        'No monthly breakdown aggregates match the current filters.': 'Tidak ada agregat breakdown bulanan yang sesuai dengan filter saat ini.',
        'No maintenance plans match the filters.': 'Tidak ada rencana maintenance yang sesuai dengan filter.',
        'No maintenance scheduled on this date.': 'Tidak ada maintenance terjadwal pada tanggal ini.',
        'No employees found.': 'Tidak ada karyawan yang ditemukan.',
        'No materials listed': 'Tidak ada material yang dicantumkan',
        'Edit Maintenance Plan': 'Ubah Rencana Maintenance',
        'Select Storage Location': 'Pilih Lokasi Penyimpanan',
        'Select employee': 'Pilih karyawan',
        'Select notification': 'Pilih notifikasi',
        'Restore notifications': 'Pulihkan notifikasi',
        'Mark as unread': 'Tandai belum dibaca',
        'Mark as read': 'Tandai sudah dibaca',
        'Delete notification': 'Hapus notifikasi',
        'Technician': 'Teknisi',
        'Priority': 'Prioritas',
        'Edit': 'Ubah',
        'Activate': 'Aktifkan',
        'Deactivate': 'Nonaktifkan',
        'Remove': 'Hapus',
        'Qty': 'Jumlah',
        'UOM': 'Satuan',
        'Storage': 'Penyimpanan',
        'Shortage': 'Kekurangan',
        'Available stock:': 'Stok tersedia:',
        'Stock is sufficient for this request.': 'Stok mencukupi untuk permintaan ini.',
        'Add at least one material.': 'Tambahkan minimal satu material.',
        'Ready: all materials can be reserved.': 'Siap: semua material dapat dipesan.',
        'Cancel this maintenance plan and release any reserved material?': 'Batalkan rencana maintenance ini dan lepaskan material yang telah dipesan?',
        'Delete this maintenance plan?': 'Hapus rencana maintenance ini?',
        'Plan cancelled and reservations released.': 'Rencana dibatalkan dan reservasi material dilepaskan.',
        'Plan cannot be completed while material preparation is insufficient.': 'Rencana tidak dapat diselesaikan karena persiapan material belum mencukupi.',
        'Cancelled plans cannot be completed.': 'Rencana yang dibatalkan tidak dapat diselesaikan.',
        'Plan completed; material usage recorded in frontend demo inventory.': 'Rencana selesai; penggunaan material dicatat pada inventori demo frontend.',
        'Maintenance Plan deleted.': 'Rencana Maintenance dihapus.',
        'Enter a valid employee email address.': 'Masukkan alamat email karyawan yang valid.',
        'Employee data saved.': 'Data karyawan berhasil disimpan.',
        'Delete this notification?': 'Hapus notifikasi ini?',
        'Notifications could not be loaded.': 'Notifikasi tidak dapat dimuat.',
        'No assigned material group': 'Tidak ada grup material yang ditetapkan',
        'All notifications': 'Semua notifikasi',
        'View': 'Lihat',
        'View detail': 'Lihat detail',
        'Edit plan': 'Ubah rencana',
        'Mark as completed': 'Tandai selesai',
        'Cancel plan': 'Batalkan rencana',
        'Delete plan': 'Hapus rencana',
        'Complete': 'Selesaikan',
        'Delete': 'Hapus',
        'Maintenance plan actions': 'Tindakan rencana maintenance',
        'Pending': 'Tertunda',
        'Sent': 'Terkirim',
        'Frontend simulation': 'Simulasi frontend',
        'Reserved': 'Dipesan',
        'Released': 'Dilepaskan',
        'Used': 'Digunakan',
        'Maintenance Technician': 'Teknisi Maintenance',
        'Maintenance Supervisor': 'Supervisor Maintenance',
        'Production': 'Produksi',
        'Select a valid material from inventory master data.': 'Pilih material yang valid dari data master inventori.',
        'Quantity must be greater than zero.': 'Jumlah harus lebih besar dari nol.',
        'Required Date cannot be earlier than Request Date.': 'Tanggal Dibutuhkan tidak boleh lebih awal dari Tanggal Permintaan.',
        'Purchase Requisition created.': 'Purchase Requisition berhasil dibuat.',
        'Select an active Maintenance employee.': 'Pilih karyawan Maintenance yang aktif.',
        'Complete every material row.': 'Lengkapi setiap baris material.',
        'Maintenance Date cannot be in the past.': 'Tanggal Maintenance tidak boleh berada di masa lalu.',
        'Read status could not be loaded from browser storage.': 'Status baca tidak dapat dimuat dari penyimpanan browser.',
        'Read status could not be saved to browser storage.': 'Status baca tidak dapat disimpan ke penyimpanan browser.',
        'Deleted notifications could not be loaded from browser storage.': 'Notifikasi yang dihapus tidak dapat dimuat dari penyimpanan browser.',
        'Deleted notifications could not be saved to browser storage.': 'Notifikasi yang dihapus tidak dapat disimpan ke penyimpanan browser.',
        'Unable to load demo records. See the browser console for details.': 'Data demo tidak dapat dimuat. Lihat konsol browser untuk detailnya.',
        'No inventory receipt or movement records match these filters.': 'Tidak ada catatan penerimaan atau pergerakan inventori yang sesuai dengan filter ini.',
        'Receipt history or opening/current stock is incomplete or does not reconcile; reliable aging is unavailable.': 'Riwayat penerimaan atau stok awal/saat ini tidak lengkap atau tidak sesuai; analisis umur stok yang andal tidak tersedia.',
        'No movement history matches these filters; historical stock cannot be calculated.': 'Tidak ada riwayat pergerakan yang sesuai dengan filter ini; stok historis tidak dapat dihitung.',
        'Unable to load receipt and movement history.': 'Riwayat penerimaan dan pergerakan tidak dapat dimuat.',
        'Unable to load inventory movement history.': 'Riwayat pergerakan inventori tidak dapat dimuat.',
        'Materials with remaining receipt quantity': 'Material dengan sisa kuantitas penerimaan',
        'Materials': 'Material',
        'Limited history': 'Riwayat terbatas',
        'Historical data': 'Data historis',
        'Set target': 'Atur target',
        'No material analysis data matches the filters.': 'Tidak ada data analisis material yang sesuai dengan filter.',
        'No GI recorded': 'Tidak ada GI yang tercatat',
        'Limited prediction confidence': 'Tingkat keyakinan prediksi terbatas',
        'No rare-usage material identified.': 'Tidak ada material dengan penggunaan jarang yang ditemukan.',
        'No sudden usage or stock-risk alerts.': 'Tidak ada peringatan penggunaan mendadak atau risiko stok.',
        'No replenishment recommendations at this time.': 'Belum ada rekomendasi pengisian ulang.',
        'Open Add PR': 'Buka Tambah PR',
        'Stock risk': 'Risiko stok',
        'Trend data unavailable': 'Data tren tidak tersedia',
        'Could not load usage history.': 'Riwayat penggunaan tidak dapat dimuat.',
        'Period:': 'Periode:',
        'Notification': 'Notifikasi',
        'Notification category': 'Kategori notifikasi',
        'Only active Maintenance employees can be assigned.': 'Hanya karyawan Maintenance yang aktif yang dapat ditugaskan.',
        'Open Navigation': 'Buka navigasi',
        'Outstanding purchase requests': 'Purchase request yang masih terbuka',
        'Pending Preparation': 'Persiapan Tertunda',
        'Position': 'Jabatan',
        'PR / Start Date': 'PR / Tanggal Mulai',
        'PR Number': 'Nomor PR',
        'Prediction': 'Prediksi',
        'Predictive Replenishment': 'Perkiraan Pengisian Ulang',
        'Preparation': 'Persiapan',
        'Quantities remain separated by unit; historical stock is calculated from opening stock and signed movements. Reversal pairs offset their original transaction.': 'Kuantitas tetap dipisahkan berdasarkan satuan; stok historis dihitung dari stok awal dan pergerakan bertanda. Pasangan pembatalan mengimbangi transaksi asalnya.',
        'Rare Usage Monitoring': 'Pemantauan Penggunaan Jarang',
        'Read status': 'Status baca',
        'Ready': 'Siap',
        'Reason': 'Alasan',
        'Reason / Keterangan': 'Alasan / Keterangan',
        'Reference records': 'Catatan referensi',
        'Refresh': 'Segarkan',
        'Reminder': 'Pengingat',
        'Request Date': 'Tanggal Permintaan',
        'Required Materials': 'Material yang Dibutuhkan',
        'Reserve materials only when the plan is ready.': 'Reservasikan material hanya ketika rencana siap.',
        'Reset': 'Atur Ulang',
        'Rows per page': 'Baris per halaman',
        'Running Days': 'Hari Berjalan',
        'Running PR Monitor': 'Pemantauan PR Berjalan',
        'Sat': 'Sab',
        'Save': 'Simpan',
        'Save Plan': 'Simpan Rencana',
        'Save PR': 'Simpan PR',
        'Scheduled': 'Terjadwal',
        'Scheduled Maintenance': 'Maintenance Terjadwal',
        'Search Material ID or Description': 'Cari ID atau deskripsi material',
        'Search Request': 'Cari permintaan',
        'Select a date to view its maintenance schedules and details.': 'Pilih tanggal untuk melihat jadwal dan detail maintenance.',
        'Select a matrix group to inspect materials.': 'Pilih grup matriks untuk memeriksa material.',
        'Select a point to inspect purchase items.': 'Pilih titik untuk memeriksa item pembelian.',
        'Select Plant': 'Pilih Plant',
        'Select visible': 'Pilih yang terlihat',
        'Severity': 'Tingkat Keparahan',
        'Sidebar Navigation': 'Navigasi Bilah Sisi',
        'Special': 'Khusus',
        'Spike threshold: configurable 2x mean for materials with 3+ GI events.': 'Ambang lonjakan: dapat diatur sebesar 2x rata-rata untuk material dengan minimal 3 kejadian GI.',
        'Standard': 'Standar',
        'Start Date': 'Tanggal Mulai',
        'Stock': 'Stok',
        'Sub-parts retain their original material codes and stock balances.': 'Sub-part mempertahankan kode material dan saldo stok asal.',
        'Sudden Usage Alerts': 'Peringatan Penggunaan Mendadak',
        'Switch language to Indonesian': 'Ganti bahasa ke Indonesia',
        'Target Achievement & Demo Data Status': 'Pencapaian Target & Status Data Demo',
        'Target Lead Time': 'Target Lead Time',
        'Targets are shown only when historical actuals or an explicit configuration provide them. Completed Lead Time starts at the employee PR date and ends only when net valid GR quantity completes the requested quantity. Missing SAP dates are reported as unavailable; no PO date or 14-day assumption is used.': 'Target hanya ditampilkan apabila riwayat aktual atau konfigurasi eksplisit tersedia. Lead Time yang selesai dimulai dari tanggal PR karyawan dan berakhir hanya ketika kuantitas GR bersih yang valid memenuhi kuantitas permintaan. Tanggal SAP yang tidak tersedia dilaporkan sebagai tidak tersedia; tidak ada asumsi tanggal PO atau 14 hari.',
        'Target, actual, median, estimate, and history confidence': 'Target, aktual, median, perkiraan, dan tingkat keyakinan riwayat',
        'Toggle dark mode': 'Beralih ke mode gelap',
        'Toggle dashboard controls': 'Buka atau tutup filter dashboard',
        'Total breakdown time (minutes).': 'Total waktu breakdown (menit).',
        'Total frequency of trouble events.': 'Total frekuensi kejadian gangguan.',
        'Trigger': 'Pemicu',
        'Tue': 'Sel',
        'Unit of Measurement': 'Satuan Ukur',
        'Urgent': 'Mendesak',
        'Urgent or scheduled today': 'Mendesak atau dijadwalkan hari ini',
        'View Critical Stock details': 'Lihat detail stok kritis',
        'View Inventory Records details': 'Lihat detail catatan inventori',
        'View Lead Time details': 'Lihat detail lead time',
        'View Low Items details': 'Lihat detail stok rendah',
        'View Normal Stock details': 'Lihat detail stok normal',
        'View Reorder Level details': 'Lihat detail level pemesanan ulang',
        'View Reorder Quantity details': 'Lihat detail jumlah pemesanan ulang',
        'Warehouse / Storage Location': 'Gudang / Lokasi Penyimpanan',
        'Warehouse Code': 'Kode Gudang',
        'Warehouse Name': 'Nama Gudang',
        'Warehouse Maintenance': 'Gudang Maintenance',
        'Wed': 'Rab',
        'Worst_Mc_Apr source rows': 'Baris sumber Worst_Mc_Apr',
        'Plant Code': 'Kode Plant',
        'Plant Name': 'Nama Plant',
        'No usage history': 'Tidak ada riwayat penggunaan',
        'Email Address': 'Alamat Email',
        'Employee ID': 'ID Karyawan',
        'Machine, material, maintenance title...': 'Mesin, material, judul maintenance...',
        'Material, description...': 'Material, deskripsi...',
        'Material, document, supplier, PR...': 'Material, dokumen, pemasok, PR...',
        'PR, material, supplier, requester...': 'PR, material, pemasok, pemohon...',
        'Search employee...': 'Cari karyawan...',
        'Search material...': 'Cari material...',
        'Search PR, material, supplier...': 'Cari PR, material, pemasok...',
        'Chart type': 'Jenis grafik',
        'Company Logo': 'Logo Perusahaan',
        'Previous month': 'Bulan sebelumnya',
        'ALL': 'Semua',
        'Average Actual': 'Rata-rata Aktual',
        'Average Estimated': 'Rata-rata Perkiraan',
        'Est / Target': 'Perkiraan / Target',
        'Est.': 'Perkiraan',
        'PR Status': 'Status PR',
        'Recommendation only: staff manually creates PR through Add PR.': 'Hanya rekomendasi: staf membuat PR secara manual melalui Tambah PR.',
        'Recommended': 'Direkomendasikan',
        'Running PR': 'PR Berjalan',
        'Sun': 'Min',
        'Target Achievement': 'Pencapaian Target',
        'Timeframe': 'Rentang Waktu',
        'Thu': 'Kam',
        'Month ↓': 'Bulan ↓',
        'Breakdown Time* ↓': 'Waktu Breakdown* ↓',
        'Machine Type ↓': 'Jenis Mesin ↓'
      };

      const INDONESIAN_SOURCE_TO_ENGLISH = {
        'Cari kata kunci di seluruh field data API...': 'Search all inventory fields...',
        'Belum ada data inventory.': 'No inventory data available.',
        'Belum ada data yang cocok dengan filter atau kata kunci pencarian.': 'No inventory data matches the current filters or search keyword.',
        'Tidak ada data yang cocok dengan filter atau kata kunci pencarian.': 'No inventory data matches the current filters or search keyword.',
        'Belum ada jenis barang terdeteksi.': 'No material categories detected.',
        'Belum ada rule jenis barang yang diaktifkan.': 'No material category rules are active.',
        'Gagal memuat data!': 'Failed to load data!',
        'Terapkan ke Jenis Barang Tercantang': 'Apply to selected categories',
        'Pengaturan Minimal, Max & Normal Stock per Jenis Barang': 'Minimum, Maximum & Normal Stock Settings by Category',
        'Centang jenis barang (Category) yang ingin diatur, tentukan nilai Min/Max/Normal, lalu simpan untuk mengaktifkan status stok.': 'Select categories, set minimum/maximum/normal values, then save to enable stock status.',
        '1. Pilih Jenis Barang (Sistem Ceklis)': '1. Select Material Categories',
        'Centang Semua': 'Select All',
        'Hapus Ceklis': 'Clear Selection',
        '2. Atur Nilai Minimal, Max & Normal Stock': '2. Set Minimum, Maximum & Normal Stock',
        'Minimal Stock': 'Minimum Stock',
        'Batas bawah stok': 'Minimum stock threshold',
        'Max Stock': 'Maximum Stock',
        'Kapasitas maks stok': 'Maximum stock capacity',
        'Normal Stock (Target)': 'Normal Stock (Target)',
        'Acuan stok normal': 'Normal stock reference',
        'Reorder / Critical': 'Reorder / Critical',
        'Opsional (≤ Critical)': 'Optional (≤ Critical)',
        'Logika Aktif:': 'Active Logic:',
        'Reset Semua Rule': 'Reset All Rules',
        'Tersimpan otomatis di browser': 'Automatically saved in browser',
        'Selesai & Perbarui Dashboard': 'Done & Update Dashboard',
        'Cari kata...': 'Search...',
        'Dashboard Inventory Monitoring Warehouse': 'Inventory Monitoring Dashboard',
        'Connection Status: Connecting...': 'Connection Status: Connecting...',
        'Status Koneksi: Menghubungkan...': 'Connection Status: Connecting...',
        'Memuat data inventaris demo...': 'Loading inventory demo data...',
        'Data inventory belum tersedia.': 'Inventory demo data is unavailable.',
        'Demo data unavailable': 'Data demo tidak tersedia',
        'Unable to load local demo data': 'Tidak dapat memuat data demo lokal',
        'Contoh: 100': 'Example: 100',
        'Contoh: 20': 'Example: 20',
        'Contoh: 60': 'Example: 60',
        'Contoh: EA, KG...': 'Example: EA, KG...',
        'Jika': 'If',
        '; jika': '; if',
        'dengan target referensi': 'with target reference',
        '& batas atas': '& upper limit',
        'Rule Aktif Tersimpan (': 'Saved Active Rules (',
        'Reason / Keterangan': 'Reason / Details'
      };

      let languageObserver = null;

      function translateText(value, language) {
        const normalized = value.trim();
        let translated = normalized;
        const sortedLabel = normalized.match(/^(.*?)\s+([↑↓])$/);

        if (language === 'id') {
          translated = INDONESIAN_TRANSLATIONS[normalized] || normalized;
          if (sortedLabel && INDONESIAN_TRANSLATIONS[sortedLabel[1]]) {
            translated = `${INDONESIAN_TRANSLATIONS[sortedLabel[1]]} ${sortedLabel[2]}`;
          }
          let match = normalized.match(/^FACTORY ([A-Z0-9 -]+)$/i);
          if (match) translated = `${normalized === normalized.toUpperCase() ? 'PABRIK' : 'Pabrik'} ${match[1]}`;
          match = normalized.match(/^Showing (\d+) to (\d+) of (\d+) records$/);
          if (match) translated = `Menampilkan ${match[1]} sampai ${match[2]} dari ${match[3]} catatan`;
          match = normalized.match(/^Showing (\d+) to (\d+) of (\d+) entries$/);
          if (match) translated = `Menampilkan ${match[1]} sampai ${match[2]} dari ${match[3]} entri`;
          match = normalized.match(/^(\d+)–(\d+) of (\d+)$/);
          if (match) translated = `${match[1]}–${match[2]} dari ${match[3]}`;
          match = normalized.match(/^([\d,]+) records$/);
          if (match) translated = `${match[1]} catatan`;
          match = normalized.match(/^([\d,]+) notifications$/);
          if (match) translated = `${match[1]} notifikasi`;
          match = normalized.match(/^([\d,]+) unread$/);
          if (match) translated = `${match[1]} belum dibaca`;
          match = normalized.match(/^([\d,]+) Units?$/i);
          if (match) translated = `${match[1]} Unit`;
          match = normalized.match(/^([\d,]+) Fields Detected$/i);
          if (match) translated = `${match[1]} Field Terdeteksi`;
          match = normalized.match(/^All Inventory Fields \(([\d,]+) Fields\)$/i);
          if (match) translated = `Seluruh Field Inventori (${match[1]} Field)`;
          match = normalized.match(/^Current: (.+)$/);
          if (match) translated = `Saat Ini: ${match[1]}`;
          match = normalized.match(/^Min: (.+) • Normal: (.+) • Max: (.+)$/);
          if (match) translated = `Minimum: ${match[1]} • Normal: ${match[2]} • Maksimum: ${match[3]}`;
          match = normalized.match(/^([\d,.]+) days?$/);
          if (match) translated = `${match[1]} hari`;
          match = normalized.match(/^([\d,]+)\/([\d,]+) completed procurement cycles met material targets$/);
          if (match) translated = `${match[1]} dari ${match[2]} siklus pengadaan memenuhi target lead time material`;
          match = normalized.match(/^Completed PR: ([\d,]+)$/);
          if (match) translated = `PR Selesai: ${match[1]}`;
          match = normalized.match(/^Stock is at\/below reorder level \(([^)]+)\); outstanding PO is ([\d,.]+)\.$/);
          if (match) translated = `Stok berada di/di bawah level pemesanan ulang (${match[1]}); PO terbuka berjumlah ${match[2]}.`;
          match = normalized.match(/^Spike: ([\d,.]+) on (.+) \(threshold ([\d,.]+)\)$/);
          if (match) translated = `Lonjakan: ${match[1]} pada ${match[2]} (ambang ${match[3]})`;
          match = normalized.match(/^([\d,.]+) days ago$/);
          if (match) translated = `${match[1]} hari yang lalu`;
          match = normalized.match(/^(.*?) - last used (.+) \(([\d,]+) days ago\)\.$/);
          if (match) translated = `${match[1]} - terakhir digunakan ${match[2]} (${match[3]} hari yang lalu).`;
          match = normalized.match(/^([\d,]+) unread • ([\d,]+) total$/);
          if (match) translated = `${match[1]} belum dibaca • ${match[2]} total`;
          match = normalized.match(/^Delete all ([\d,]+) notification\(s\)\?$/);
          if (match) translated = `Hapus semua ${match[1]} notifikasi?`;
          match = normalized.match(/^Delete ([\d,]+) selected notification\(s\)\?$/);
          if (match) translated = `Hapus ${match[1]} notifikasi yang dipilih?`;
          match = normalized.match(/^Insufficient Stock: ([\d,.]+) unit\(s\) short across ([\d,]+) material\(s\)\.$/);
          if (match) translated = `Stok tidak mencukupi: kurang ${match[1]} unit pada ${match[2]} material.`;
          match = normalized.match(/^(\d+) Days Before$/);
          if (match) translated = `${match[1]} Hari Sebelumnya`;
          match = normalized.match(/^Maintenance Plan saved \((.+)\)\.$/);
          if (match) translated = `Rencana Maintenance disimpan (${INDONESIAN_TRANSLATIONS[match[1]] || match[1]}).`;
          match = normalized.match(/^Maintenance reminder: (.+)$/);
          if (match) translated = `Pengingat maintenance: ${match[1]}`;
          match = normalized.match(/^(.+) \(([^)]+)\) - (\d{4}-\d{2}-\d{2})\. Material status: (.+)\.$/);
          if (match) translated = `${match[1]} (${match[2]}) - ${match[3]}. Status material: ${INDONESIAN_TRANSLATIONS[match[4]] || match[4]}.`;
          match = normalized.match(/^(.+) - (.+) at (.+) \/ (.+): ([\d,.]+) (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]} di ${match[3]} / ${match[4]}: ${match[5]} ${match[6]}.`;
          match = normalized.match(/^(.+) - (.+) has ([\d,.]+) (.+) outstanding; expected (\d{4}-\d{2}-\d{2})\.$/);
          if (match) translated = `${match[1]} - ${match[2]}: ${match[3]} ${match[4]} masih terbuka; perkiraan tiba ${match[5]}.`;
          match = normalized.match(/^(.+) - ([\d,.]+) of ([\d,.]+) (.+) received\.$/);
          if (match) translated = `${match[1]} - ${match[2]} dari ${match[3]} ${match[4]} telah diterima.`;
          match = normalized.match(/^(.+) - ([\d,.]+) (.+) received for (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]} ${match[3]} diterima untuk ${match[4]}.`;
          match = normalized.match(/^(.+) - (.+) requests ([\d,.]+); available ([\d,.]+) (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]}: diminta ${match[3]}; tersedia ${match[4]} ${match[5]}.`;
          match = normalized.match(/^(.+) - (.+) has no assigned material group\.$/);
          if (match) translated = `${match[1]} - ${match[2]} tidak memiliki grup material.`;
          match = normalized.match(/^(.+) - (.+) has no effective goods issue history\.$/);
          if (match) translated = `${match[1]} - ${match[2]} tidak memiliki riwayat goods issue yang valid.`;
          match = normalized.match(/^(.+) - (.+) ([+-][\d,.]+) (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]}: pergerakan ${match[3]} ${match[4]}.`;
          match = normalized.match(/^([\d,]+) requests today • ([\d,]+) insufficient stock • ([\d,]+) out of stock\. Remaining quantity is projected; it does not change MB52 stock\.$/);
          if (match) translated = `${match[1]} permintaan hari ini • ${match[2]} stok tidak mencukupi • ${match[3]} stok habis. Sisa stok merupakan proyeksi; tidak mengubah stok MB52.`;
          match = normalized.match(/^([+-]?[\d,]+) \(([^)]+)\) vs previous period$/);
          if (match) translated = `${match[1]} (${match[2]}) dibanding periode sebelumnya`;
          match = normalized.match(/^Page (\d+) of (\d+)$/);
          if (match) translated = `Halaman ${match[1]} dari ${match[2]}`;
          match = normalized.match(/^(\d+) Data Fields • (\d+) Rows$/);
          if (match) translated = `${match[1]} Field Data • ${match[2]} Baris`;
          match = normalized.match(/^(\d+) data fields$/i);
          if (match) translated = `${match[1]} field data`;
          match = normalized.match(/^(\d+) Units? \((\d+) Records?\)$/);
          if (match) translated = `${match[1]} Unit (${match[2]} Catatan)`;
          match = normalized.match(/^Local demo: (\d+) fields, (\d+) rows$/);
          if (match) translated = `Demo lokal: ${match[1]} field, ${match[2]} baris`;
          match = normalized.match(/^Healthy range \(\+(\d+) unclassified\)$/);
          if (match) translated = `Rentang sehat (+${match[1]} belum diklasifikasikan)`;
          match = normalized.match(/^Urutan (\d+) kolom mengikuti persis field API(.*)$/);
          if (match) translated = `Urutan ${match[1]} kolom mengikuti seluruh field API${match[2]}`;
        } else {
          const english = Object.entries(INDONESIAN_TRANSLATIONS).find(([, id]) => id === normalized);
          translated = english ? english[0] : (INDONESIAN_SOURCE_TO_ENGLISH[normalized] || normalized);
          if (sortedLabel) {
            const englishBase = Object.entries(INDONESIAN_TRANSLATIONS).find(([, id]) => id === sortedLabel[1]);
            if (englishBase) translated = `${englishBase[0]} ${sortedLabel[2]}`;
          }
          let match = normalized.match(/^PABRIK ([A-Z0-9 -]+)$/i);
          if (match) translated = `FACTORY ${match[1]}`;
          match = normalized.match(/^Menampilkan (\d+) sampai (\d+) dari (\d+) catatan$/);
          if (match) translated = `Showing ${match[1]} to ${match[2]} of ${match[3]} records`;
          match = normalized.match(/^Menampilkan (\d+) sampai (\d+) dari (\d+) entri$/);
          if (match) translated = `Showing ${match[1]} to ${match[2]} of ${match[3]} entries`;
          match = normalized.match(/^(\d+)–(\d+) dari (\d+)$/);
          if (match) translated = `${match[1]}–${match[2]} of ${match[3]}`;
          match = normalized.match(/^([\d,]+) catatan$/);
          if (match) translated = `${match[1]} records`;
          match = normalized.match(/^([\d,]+) notifikasi$/);
          if (match) translated = `${match[1]} notifications`;
          match = normalized.match(/^([\d,]+) belum dibaca$/);
          if (match) translated = `${match[1]} unread`;
          match = normalized.match(/^Hapus semua ([\d,]+) notifikasi\?$/);
          if (match) translated = `Delete all ${match[1]} notification(s)?`;
          match = normalized.match(/^Hapus ([\d,]+) notifikasi yang dipilih\?$/);
          if (match) translated = `Delete ${match[1]} selected notification(s)?`;
          match = normalized.match(/^Stok tidak mencukupi: kurang ([\d,.]+) unit pada ([\d,]+) material\.$/);
          if (match) translated = `Insufficient Stock: ${match[1]} unit(s) short across ${match[2]} material(s).`;
          match = normalized.match(/^(\d+) Hari Sebelumnya$/);
          if (match) translated = `${match[1]} Days Before`;
          match = normalized.match(/^Rencana Maintenance disimpan \((.+)\)\.$/);
          if (match) {
            const englishStatus = Object.entries(INDONESIAN_TRANSLATIONS).find(([, id]) => id === match[1]);
            translated = `Maintenance Plan saved (${englishStatus ? englishStatus[0] : match[1]}).`;
          }
          match = normalized.match(/^Pengingat maintenance: (.+)$/);
          if (match) translated = `Maintenance reminder: ${match[1]}`;
          match = normalized.match(/^(.+) \(([^)]+)\) - (\d{4}-\d{2}-\d{2})\. Status material: (.+)\.$/);
          if (match) {
            const englishStatus = Object.entries(INDONESIAN_TRANSLATIONS).find(([, id]) => id === match[4]);
            translated = `${match[1]} (${match[2]}) - ${match[3]}. Material status: ${englishStatus ? englishStatus[0] : match[4]}.`;
          }
          match = normalized.match(/^(.+) - (.+) di (.+) \/ (.+): ([\d,.]+) (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]} at ${match[3]} / ${match[4]}: ${match[5]} ${match[6]}.`;
          match = normalized.match(/^(.+) - (.+): ([\d,.]+) (.+) masih terbuka; perkiraan tiba (\d{4}-\d{2}-\d{2})\.$/);
          if (match) translated = `${match[1]} - ${match[2]} has ${match[3]} ${match[4]} outstanding; expected ${match[5]}.`;
          match = normalized.match(/^(.+) - ([\d,.]+) dari ([\d,.]+) (.+) telah diterima\.$/);
          if (match) translated = `${match[1]} - ${match[2]} of ${match[3]} ${match[4]} received.`;
          match = normalized.match(/^(.+) - ([\d,.]+) (.+) diterima untuk (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]} ${match[3]} received for ${match[4]}.`;
          match = normalized.match(/^(.+) - (.+): diminta ([\d,.]+); tersedia ([\d,.]+) (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]} requests ${match[3]}; available ${match[4]} ${match[5]}.`;
          match = normalized.match(/^(.+) - (.+) tidak memiliki grup material\.$/);
          if (match) translated = `${match[1]} - ${match[2]} has no assigned material group.`;
          match = normalized.match(/^(.+) - (.+) tidak memiliki riwayat goods issue yang valid\.$/);
          if (match) translated = `${match[1]} - ${match[2]} has no effective goods issue history.`;
          match = normalized.match(/^(.+) - (.+): pergerakan ([+-][\d,.]+) (.+)\.$/);
          if (match) translated = `${match[1]} - ${match[2]} ${match[3]} ${match[4]}.`;
          match = normalized.match(/^([\d,]+) Unit$/);
          if (match) translated = `${match[1]} ${match[1] === '1' ? 'Unit' : 'Units'}`;
          match = normalized.match(/^([\d,]+) Field Terdeteksi$/);
          if (match) translated = `${match[1]} Fields Detected`;
          match = normalized.match(/^Seluruh Field Inventori \(([\d,]+) Field\)$/);
          if (match) translated = `All Inventory Fields (${match[1]} Fields)`;
          match = normalized.match(/^Saat Ini: (.+)$/);
          if (match) translated = `Current: ${match[1]}`;
          match = normalized.match(/^Minimum: (.+) • Normal: (.+) • Maksimum: (.+)$/);
          if (match) translated = `Min: ${match[1]} • Normal: ${match[2]} • Max: ${match[3]}`;
          match = normalized.match(/^([\d,.]+) hari$/);
          if (match) translated = `${match[1]} ${match[1] === '1' ? 'day' : 'days'}`;
          match = normalized.match(/^([\d,]+) dari ([\d,]+) siklus pengadaan memenuhi target lead time material$/);
          if (match) translated = `${match[1]}/${match[2]} completed procurement cycles met material targets`;
          match = normalized.match(/^PR Selesai: ([\d,]+)$/);
          if (match) translated = `Completed PR: ${match[1]}`;
          match = normalized.match(/^Stok berada di\/di bawah level pemesanan ulang \(([^)]+)\); PO terbuka berjumlah ([\d,.]+)\.$/);
          if (match) translated = `Stock is at/below reorder level (${match[1]}); outstanding PO is ${match[2]}.`;
          match = normalized.match(/^Lonjakan: ([\d,.]+) pada (.+) \(ambang ([\d,.]+)\)$/);
          if (match) translated = `Spike: ${match[1]} on ${match[2]} (threshold ${match[3]})`;
          match = normalized.match(/^([\d,.]+) hari yang lalu$/);
          if (match) translated = `${match[1]} days ago`;
          match = normalized.match(/^(.*?) - terakhir digunakan (.+) \(([\d,]+) hari yang lalu\)\.$/);
          if (match) translated = `${match[1]} - last used ${match[2]} (${match[3]} days ago).`;
          match = normalized.match(/^([\d,]+) belum dibaca • ([\d,]+) total$/);
          if (match) translated = `${match[1]} unread • ${match[2]} total`;
          match = normalized.match(/^([\d,]+) permintaan hari ini • ([\d,]+) stok tidak mencukupi • ([\d,]+) stok habis\. Sisa stok merupakan proyeksi; tidak mengubah stok MB52\.$/);
          if (match) translated = `${match[1]} requests today • ${match[2]} insufficient stock • ${match[3]} out of stock. Remaining quantity is projected; it does not change MB52 stock.`;
          match = normalized.match(/^([+-]?[\d,]+) \(([^)]+)\) dibanding periode sebelumnya$/);
          if (match) translated = `${match[1]} (${match[2]}) vs previous period`;
          match = normalized.match(/^Halaman (\d+) dari (\d+)$/);
          if (match) translated = `Page ${match[1]} of ${match[2]}`;
          match = normalized.match(/^(\d+) Field Data • (\d+) Baris$/);
          if (match) translated = `${match[1]} Data Fields • ${match[2]} Rows`;
          match = normalized.match(/^(\d+) field data$/i);
          if (match) translated = `${match[1]} data fields`;
          match = normalized.match(/^(\d+) Unit \((\d+) Catatan\)$/);
          if (match) translated = `${match[1]} Units (${match[2]} Records)`;
          match = normalized.match(/^Demo lokal: (\d+) field, (\d+) baris$/);
          if (match) translated = `Local demo: ${match[1]} fields, ${match[2]} rows`;
          match = normalized.match(/^Rentang sehat \(\+(\d+) belum diklasifikasikan\)$/);
          if (match) translated = `Healthy range (+${match[1]} unclassified)`;
          match = normalized.match(/^Urutan (\d+) kolom mengikuti persis field API(.*)$/);
          if (match) translated = `Column order follows all ${match[1]} API fields${match[2]}`;
        }

        return value.replace(normalized, translated);
      }

      function translateSubtree(root, language) {
        if (!root) return;
        if (root.nodeType === Node.TEXT_NODE) {
          const parent = root.parentElement;
          if (parent && !parent.closest('script, style, textarea, [data-no-translate]')) {
            const updated = translateText(root.nodeValue || '', language);
            if (updated !== root.nodeValue) root.nodeValue = updated;
          }
          return;
        }

        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const parent = node.parentElement;
          if (!parent || parent.closest('script, style, textarea, [data-no-translate]')) continue;
          const updated = translateText(node.nodeValue || '', language);
          if (updated !== node.nodeValue) node.nodeValue = updated;
        }

        const elements = root.nodeType === Node.ELEMENT_NODE ? [root, ...root.querySelectorAll('*')] : [];
        elements.forEach(element => {
          ['placeholder', 'title', 'aria-label'].forEach(attribute => {
            const value = element.getAttribute(attribute);
            if (!value) return;
            const updated = translateText(value, language);
            if (updated !== value) element.setAttribute(attribute, updated);
          });
        });
      }

      function applyLanguage(language) {
        state.language = language === 'id' ? 'id' : 'en';
        saveLanguage(state.language);
        document.documentElement.lang = state.language;
        translateSubtree(document.body, state.language);

        document.getElementById('languageToggleLabel').textContent = state.language === 'id' ? 'IND' : 'ENG';
        document.getElementById('languageToggleBtn').setAttribute(
          'aria-label',
          state.language === 'id' ? 'Ganti bahasa ke Inggris' : 'Switch language to Indonesian'
        );
        const themeLabel = state.language === 'id'
          ? (state.theme === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap')
          : (state.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
        document.getElementById('themeToggleBtn').setAttribute('aria-label', themeLabel);

        if (!languageObserver) {
          languageObserver = new MutationObserver(mutations => {
            mutations.forEach(mutation => {
              if (mutation.type === 'characterData') {
                translateSubtree(mutation.target.parentElement, state.language);
              } else {
                mutation.addedNodes.forEach(node => {
                  if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
                    translateSubtree(node, state.language);
                  }
                });
              }
            });
          });
          languageObserver.observe(document.body, {
            childList: true,
            characterData: true,
            subtree: true
          });
        }
      }

      function showToast(msg) {
        const toast = document.getElementById('toastBanner');
        const text = document.getElementById('toastMessage');
        text.textContent = msg;
        toast.classList.remove('hidden');
        clearTimeout(toast._timeout);
        toast._timeout = setTimeout(() => {
          toast.classList.add('hidden');
        }, 4000);
      }

      function updateStickySidebarOffset() {
        const header = document.getElementById('topAppHeader');
        const sidebar = document.getElementById('sidebarDrawer');
        if (!header || !sidebar) return;
        const headerHeight = header.offsetHeight || 104;
        if (window.innerWidth >= 1024) {
          sidebar.style.top = `${headerHeight}px`;
          sidebar.style.height = `calc(100vh - ${headerHeight}px)`;
        } else {
          sidebar.style.top = '0px';
          sidebar.style.height = '100vh';
        }
      }

      function getStatusBadgeHTML(status) {
        if (status === 'Critical') {
          return `<span class="stock-status-critical inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-bold bg-[#D62828] text-white">
                    <span class="w-1.5 h-1.5 rounded-full bg-white"></span>Critical
                  </span>`;
        }
        if (status === 'Low') {
          return `<span class="stock-status-low status-badge-warning inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-bold border">
                    <span class="stock-status-low-dot w-1.5 h-1.5 rounded-full"></span>Low
                  </span>`;
        }
        if (status === 'Normal') {
          return `<span class="stock-status-normal status-badge-success inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-semibold bg-[#DCFCE7] text-[#166534] border border-[#22C55E]">
                    <span class="w-1.5 h-1.5 rounded-full bg-[#22C55E]"></span>Normal
                  </span>`;
        }
        if (status === 'Out of Stock') {
          return `<span class="stock-status-out-of-stock status-badge-info inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-bold border">
                    <span class="stock-status-out-of-stock-dot w-1.5 h-1.5 rounded-full"></span>Out of Stock
                  </span>`;
        }
        return `<span class="stock-status-unclassified status-badge-neutral inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-semibold border border-dashed">
                  Unclassified
                </span>`;
      }

      function getGlobalFilteredRecords() {
        return state.records.filter(rec => {
          const matchPlant = state.plantFilter === 'ALL' || rec.plantCode === state.plantFilter;
          const matchWh = state.warehouseFilter === 'ALL' || rec.warehouseCode === state.warehouseFilter;
          return matchPlant && matchWh;
        });
      }

      function applyInventoryPage(pageData) {
        state.records = pageData.records.map(record => ({
          ...record,
          status: getRecordStatus(record)
        }));
        state.dynamicColumns = pageData.dynamicColumns;
        state.schemaRoles = {
          idField: 'materialCode',
          nameField: 'materialName',
          categoryField: 'materialCategory',
          qtyField: 'currentStock',
          numericFields: new Set(['currentStock', 'minimumStock', 'maximumStock', 'reorderLevel', 'reorderQuantity', 'leadTimeDays', 'usageFrequency'])
        };
        state.totalRecordCount = state.records.length;
        state.totalPageCount = Math.max(1, Math.ceil(state.records.length / state.pageSize));
        const normalizedFields = new Set(pageData.dynamicColumns.map(field =>
          field.split('.').pop().replace(/[^a-z0-9]/gi, '').toLowerCase()
        ));
        const hasStatusField = ['status', 'stockstatus', 'inventorystatus']
          .some(field => normalizedFields.has(field));
        const hasThresholdFields =
          ['quantity', 'qty', 'stock', 'currentstock'].some(field => normalizedFields.has(field)) &&
          ['minimumstock', 'minstock', 'minimum'].some(field => normalizedFields.has(field)) &&
          ['reorderlevel', 'reorderpoint', 'rop'].some(field => normalizedFields.has(field));
        state.statusFieldAvailable = hasStatusField || hasThresholdFields;
        state.isConnected = true;
      }

      async function loadMaterialDetails(materialCode) {
        if (!materialCode) {
          state.detailRecords = [];
          renderMaterialDetailsView();
          return;
        }
        state.detailRecords = getGlobalFilteredRecords()
          .filter(record => record.materialCode === materialCode);
        renderMaterialDetailsView();
      }

      async function loadWatchlistRecords() {
        if (!state.statusFieldAvailable) {
          state.watchlistRecords = [];
          return;
        }
        state.watchlistRecords = getGlobalFilteredRecords()
          .filter(record => record.status === 'Critical' || record.status === 'Low')
          .slice(0, 10);
      }

      async function loadMonitoringPage() {
        const requestSequence = ++state.inventoryRequestSequence;
        state.tableLoading = true;
        renderMonitoringTable();
        try {
          const pageData = await getInventory();
          if (requestSequence !== state.inventoryRequestSequence) return;
          applyInventoryPage(pageData);
          if (state.currentPage > state.totalPageCount) {
            state.currentPage = state.totalPageCount;
            return loadMonitoringPage();
          }
          state.tableLoading = false;
          renderMonitoringTable();
          updateScopeTags();
        } catch (error) {
          if (requestSequence !== state.inventoryRequestSequence) return;
          state.tableLoading = false;
          showToast(`Gagal memuat halaman inventory: ${error.message}`);
        }
      }

      async function refreshDashboardSummary() {
        state.dashboardSummary = buildDashboardSummary(getGlobalFilteredRecords());
        return state.dashboardSummary;
      }

      async function refreshDashboardViews() {
        await Promise.all([
          loadMonitoringPage(),
          refreshDashboardSummary().catch(error =>
            showToast(`Gagal memuat ringkasan dashboard: ${error.message}`))
        ]);
        await loadWatchlistRecords().catch(error =>
          showToast(`Gagal memuat watchlist: ${error.message}`));
        renderAllViews();
      }

      async function reloadDemoData(options = { silentSuccessToast: false }) {
        const emptyState = document.getElementById('disconnectedEmptyState');
        const activeContent = document.getElementById('activeDashboardContent');
        const sapBadge = document.getElementById('dataSourceBadge');
        const sapDot = document.getElementById('dataSourceDot');
        const sapText = document.getElementById('dataSourceText');
        const syncStatusText = document.getElementById('syncStatusText');
        const exportBtn = document.getElementById('openExportModalBtn');
        const emptyErrorNote = document.getElementById('emptyErrorNote');

        sapBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F3F4F6] text-[#374151] border border-[#D1D5DB]';
        sapDot.className = 'w-2 h-2 rounded-full bg-[#D62828] animate-pulse';
        sapText.textContent = 'Loading demo';
        syncStatusText.textContent = 'Loading local dummy data';
        emptyErrorNote.classList.add('hidden');
        updateStickySidebarOffset();

        try {
          const [pageData, filters] = await Promise.all([
            getInventory(),
            getInventoryOptions()
          ]);

          applyInventoryPage(pageData);
          state.filterOptions = filters;
          state.dashboardSummary = buildDashboardSummary(getGlobalFilteredRecords());
          await loadWatchlistRecords();

          emptyState.classList.add('hidden');
          activeContent.classList.remove('hidden');
          exportBtn.disabled = false;

          sapBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F3F4F6] text-[#1F2937] border border-[#374151]';
          sapDot.className = 'w-2 h-2 rounded-full bg-[#1F2937]';
          sapText.textContent = 'Demo data';
          syncStatusText.textContent =
            `Local demo: ${state.dynamicColumns.length} fields, ${state.totalRecordCount.toLocaleString()} rows`;

          const now = new Date();
          const next = new Date(now.getTime() + state.refreshIntervalMs);
          state.lastRefreshDate = now;
          state.nextRefreshDate = next;
          document.getElementById('lastRefreshText').textContent = `${formatTimestamp(now)}`;
          document.getElementById('nextRefreshText').textContent = formatTimestamp(next);

          populateFilterDropdownOptions();
          startAutoRefreshScheduler();
          renderAllViews();
          updateStickySidebarOffset();

          if (!options.silentSuccessToast) {
            showToast(`Demo inventory reloaded (${state.totalRecordCount.toLocaleString()} rows).`);
          }
          return true;
        } catch (err) {
          state.isConnected = false;
          stopAutoRefreshScheduler();
          activeContent.classList.add('hidden');
          emptyState.classList.remove('hidden');
          exportBtn.disabled = true;
          sapBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FEE2E2] text-[#991B1B] border border-[#D62828]';
          sapDot.className = 'w-2 h-2 rounded-full bg-[#D62828]';
          sapText.textContent = 'Demo data unavailable';
          syncStatusText.textContent = 'Unable to load local demo data';
          emptyErrorNote.textContent = `Failed to load local demo data: ${err.message}`;
          emptyErrorNote.classList.remove('hidden');

          updateStickySidebarOffset();
          showToast(`Gagal memuat data demo: ${err.message}`);
          return false;
        }
      }

      function startAutoRefreshScheduler() {
        stopAutoRefreshScheduler();
        state.refreshTimerId = setInterval(() => {
          reloadDemoData({ silentSuccessToast: true });
        }, state.refreshIntervalMs);
      }

      function stopAutoRefreshScheduler() {
        if (state.refreshTimerId) {
          clearInterval(state.refreshTimerId);
          state.refreshTimerId = null;
        }
      }

      /* =====================================================================
         6. POPULATE DYNAMIC DROPDOWN OPTIONS FROM API DATA
         ===================================================================== */
      function populateFilterDropdownOptions() {
        const plantMap = new Map();
        (state.filterOptions.plants || []).forEach(code => {
          plantMap.set(code, KNOWN_PLANT_LABELS[code] || code);
        });
        state.plantOptionsMap = plantMap;
        const plantSelect = document.getElementById('globalPlantFilter');
        plantSelect.innerHTML = '<option value="ALL">All Plants</option>' +
          [...plantMap.entries()]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([code, name]) => `<option value="${escapeHtml(code)}">${escapeHtml(name)}</option>`)
            .join('');
        if (!plantMap.has(state.plantFilter)) state.plantFilter = 'ALL';
        plantSelect.value = state.plantFilter;

        const whMap = new Map();
        (state.filterOptions.storageLocations || []).forEach(code => {
          whMap.set(code, KNOWN_WAREHOUSE_LABELS[code] || code);
        });
        state.warehouseOptionsMap = whMap;
        if (!whMap.has(state.warehouseFilter)) state.warehouseFilter = 'ALL';

        const categories = [...new Set(state.filterOptions.categories || [])].sort();
        const tableCatSelect = document.getElementById('tableCategoryFilter');
        tableCatSelect.innerHTML = '<option value="ALL">All Categories</option>' +
          categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

        const uniqueMaterialsMap = new Map();
        (state.dashboardSummary?.topMaterials || []).forEach(item => {
          uniqueMaterialsMap.set(item.code, item.name);
        });
        state.records.forEach(r => {
          if (!uniqueMaterialsMap.has(r.materialCode)) {
            uniqueMaterialsMap.set(r.materialCode, r.materialName);
          }
        });
        const uniqueMaterials = [...uniqueMaterialsMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
        state.materialOptions = uniqueMaterials;

        const detailMatSelect = document.getElementById('detailMaterialSelector');
        detailMatSelect.innerHTML = uniqueMaterials
          .map(([code, name]) => `<option value="${escapeHtml(code)}">${escapeHtml(code)} - ${escapeHtml(name)}</option>`)
          .join('');
        if (uniqueMaterials.length > 0 && !uniqueMaterialsMap.has(state.selectedDetailMaterial)) {
          state.selectedDetailMaterial = uniqueMaterials[0][0];
        }
        filterDetailMaterialOptions(uniqueMaterials);
      }

      function filterDetailMaterialOptions(materials) {
        const source = materials || state.materialOptions || [...new Set(state.records.map(r => r.materialCode))].map(code => [
          code,
          state.records.find(r => r.materialCode === code)?.materialName || code
        ]);
        const query = (state.detailSearch || '').trim().toLowerCase();
        const filtered = source.filter(([code, name]) =>
          !query ||
          String(code).toLowerCase().includes(query) ||
          String(name).toLowerCase().includes(query)
        );

        const detailMatSelect = document.getElementById('detailMaterialSelector');
        detailMatSelect.innerHTML = filtered.length
          ? filtered.map(([code, name]) => `<option value="${escapeHtml(code)}">${escapeHtml(code)} - ${escapeHtml(name)}</option>`).join('')
          : `<option value="">No matching material</option>`;

        if (filtered.length > 0) {
          const selectedStillVisible = filtered.some(([code]) => code === state.selectedDetailMaterial);
          if (!selectedStillVisible) state.selectedDetailMaterial = filtered[0][0];
          detailMatSelect.value = state.selectedDetailMaterial;
          state.detailRecords = getGlobalFilteredRecords()
            .filter(record => record.materialCode === state.selectedDetailMaterial);
          renderMaterialDetailsView();
        }
      }

      /* =====================================================================
         7. RENDERING VIEWS
         ===================================================================== */
      function renderAllViews() {
        if (!state.isConnected) return;
        updateScopeTags();
        window.dispatchEvent(new CustomEvent('dashboard-scope-change', {
          detail: { plant: state.plantFilter, warehouse: state.warehouseFilter }
        }));
        state.dashboardSummary = buildDashboardSummary(getGlobalFilteredRecords());
        renderOverviewView();
        renderMonitoringTable();
        renderAnalyticsView();
        renderMaterialDetailsView();
      }

      function recalculateAllRecordStatuses() {
        state.records = state.records.map(r => ({
          ...r,
          status: getRecordStatus(r)
        }));
        state.watchlistRecords = getGlobalFilteredRecords()
          .filter(record => record.status === 'Critical' || record.status === 'Low')
          .slice(0, 10);
      }

      function renderStockSettingsModal() {
        const checklistContainer = document.getElementById('categoryChecklistContainer');
        const rulesListContainer = document.getElementById('activeRulesList');
        const rulesCountEl = document.getElementById('activeRulesCount');

        const apiCategories = [...new Set(state.filterOptions.categories || [])].sort();
        const categoryCountMap = new Map((state.dashboardSummary?.byCategory || [])
          .map(item => [item.name, item.records]));
        const ruleKeys = Object.keys(state.stockRules).sort();
        const allCategories = [...new Set([...apiCategories, ...ruleKeys])].sort();

        rulesCountEl.textContent = String(ruleKeys.length);

        if (allCategories.length === 0) {
          checklistContainer.innerHTML = `<div class="text-xs text-[#6B7280] col-span-2">Belum ada jenis barang terdeteksi.</div>`;
        } else {
          checklistContainer.innerHTML = allCategories.map((cat, idx) => {
            const hasRule = Boolean(state.stockRules[cat]);
            const itemCount = categoryCountMap.get(cat) || 0;
            const ruleBadge = hasRule
              ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#FEE2E2] text-[#991B1B]">Aktif</span>`
              : `<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F3F4F6] text-[#6B7280]">Default</span>`;
            return `
              <label for="catCheck_${idx}" class="flex items-center justify-between gap-2 p-2.5 rounded-xl border ${hasRule ? 'border-[#D62828] bg-[#FEF2F2]/60' : 'border-[#E5E7EB] bg-white'} hover:bg-[#F8F9FA] cursor-pointer transition-colors">
                <span class="flex items-center gap-2 min-w-0">
                  <input id="catCheck_${idx}" type="checkbox" value="${escapeHtml(cat)}" ${hasRule ? 'checked' : ''}
                    class="stock-category-checkbox w-4 h-4 rounded border-[#D1D5DB] text-[#D62828] focus:ring-[#D62828] accent-[#D62828] shrink-0" />
                  <span class="text-xs font-semibold text-[#1F2937] truncate">${escapeHtml(cat)}</span>
                  <span class="text-[10px] text-[#6B7280] tabular-nums shrink-0">(${itemCount})</span>
                </span>
                ${ruleBadge}
              </label>
            `;
          }).join('');
        }

        if (ruleKeys.length === 0) {
          rulesListContainer.innerHTML = `<div class="p-4 text-center text-xs text-[#6B7280]">Belum ada rule jenis barang yang diaktifkan.</div>`;
        } else {
          rulesListContainer.innerHTML = ruleKeys.map(cat => {
            const rule = state.stockRules[cat];
            const minTxt = rule.minStock !== null && rule.minStock !== undefined ? rule.minStock : '-';
            const maxTxt = rule.maxStock !== null && rule.maxStock !== undefined ? rule.maxStock : '-';
            const normTxt = rule.normalStock !== null && rule.normalStock !== undefined ? rule.normalStock : '-';
            const ropTxt = rule.reorderLevel !== null && rule.reorderLevel !== undefined ? rule.reorderLevel : 'Auto';
            return `
              <div class="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div>
                  <div class="font-bold text-[#1F2937]">${escapeHtml(cat)}</div>
                  <div class="flex flex-wrap items-center gap-2 mt-1 tabular-nums text-[11px]">
                    <span class="px-2 py-0.5 rounded bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] font-semibold">Min: ${minTxt}</span>
                    <span class="px-2 py-0.5 rounded bg-[#F3F4F6] text-[#1F2937] border border-[#E5E7EB] font-semibold">Max: ${maxTxt}</span>
                    <span class="px-2 py-0.5 rounded bg-[#F8F9FA] text-[#374151] border border-[#D1D5DB] font-semibold">Normal: ${normTxt}</span>
                    <span class="px-2 py-0.5 rounded bg-white text-[#6B7280] border border-[#E5E7EB]">Critical &le; ${ropTxt}</span>
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button type="button" data-load-rule="${escapeHtml(cat)}"
                    class="load-rule-btn px-2.5 py-1 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#374151]">
                    Edit
                  </button>
                  <button type="button" data-delete-rule="${escapeHtml(cat)}"
                    class="delete-rule-btn px-2.5 py-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[11px] font-semibold text-[#991B1B]">
                    Hapus
                  </button>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      function openStockSettingsModal() {
        renderStockSettingsModal();
        const modal = document.getElementById('stockSettingsModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
      }

      function closeStockSettingsModal() {
        const modal = document.getElementById('stockSettingsModal');
        modal.classList.add('hidden');
        modal.classList.remove('flex');
      }

      function updateScopeTags() {
        const pLabel = state.plantFilter === 'ALL'
          ? 'All Plants'
          : (state.plantOptionsMap.get(state.plantFilter) || state.plantFilter);
        const wLabel = state.warehouseFilter === 'ALL'
          ? 'All Warehouses'
          : (state.warehouseOptionsMap.get(state.warehouseFilter) || state.warehouseFilter);
        document.getElementById('scopePlantTag').textContent = pLabel;
        const scopeWarehouseTag = document.getElementById('scopeWarehouseTag');
        if (scopeWarehouseTag) scopeWarehouseTag.textContent = wLabel;
        document.getElementById('scopeSchemaTag').textContent =
          `${state.dynamicColumns.length} Data Fields • ${getGlobalFilteredRecords().length.toLocaleString()} Rows`;
      }

      /* -------------------- VIEW 1: OVERVIEW -------------------- */
      function renderOverviewView() {
        const summary = state.dashboardSummary || {};
        const filtered = getGlobalFilteredRecords();

        const totalRecords = Number(summary.transactionCount ?? state.totalRecordCount) || 0;
        const uniqueMaterialCount = Number(summary.totalMaterial) || 0;
        const criticalCount = Number(summary.critical) || 0;
        const lowCount = Number(summary.lowStock) || 0;
        const normalCount = Number(summary.normalStock) || 0;
        const outOfStockCount = Number(summary.outOfStock) || 0;
        const unclassifiedCount = summary.stockClassificationAvailable
          ? Math.max(0, totalRecords - criticalCount - lowCount - normalCount - (Number(summary.outOfStock) || 0))
          : totalRecords;

        document.getElementById('kpiUniqueMaterials').textContent = uniqueMaterialCount.toLocaleString();
        document.getElementById('kpiTotalRecords').textContent = totalRecords.toLocaleString();
        document.getElementById('kpiCriticalCount').textContent = criticalCount.toLocaleString();
        document.getElementById('kpiLowCount').textContent = lowCount.toLocaleString();
        document.getElementById('kpiNormalCount').textContent = normalCount.toLocaleString();
        const averages = summary.averages || {};
        document.getElementById('kpiReorderLevel').textContent =
          Math.round(Number(averages.reorderLevel) || 0).toLocaleString();
        document.getElementById('kpiReorderQuantity').textContent =
          Math.round(Number(averages.reorderQuantity) || 0).toLocaleString();
        document.getElementById('kpiUnclassifiedNote').textContent =
          unclassifiedCount > 0
            ? `Healthy range (+${unclassifiedCount} unclassified)`
            : 'Healthy stock levels';

        renderChart('overviewStatusChart', {
          type: 'doughnut',
          data: {
            labels: ['Critical', 'Low', 'Normal', 'Out of Stock', 'Unclassified'].map(label => translateText(label, state.language)),
            datasets: [{
              data: [criticalCount, lowCount, normalCount, outOfStockCount, unclassifiedCount],
              backgroundColor: ['#DC2626', '#F59E0B', '#22C55E', '#3B82F6', '#94A3B8'],
              borderColor: state.theme === 'dark' ? '#1F2937' : '#FFFFFF',
              borderWidth: 2
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '64%',
            plugins: {
              legend: {
                position: 'bottom',
                labels: {
                  color: state.theme === 'dark' ? '#F9FAFB' : '#374151',
                  font: { family: 'Inter', size: 11, weight: '600' },
                  padding: 14,
                  usePointStyle: true
                }
              }
            }
          }
        });

        const warehouseSummary = summary.byStorageLocation || [];
        const whKeys = warehouseSummary.map(item => item.name);
        const whLabels = whKeys.map(k => (state.warehouseOptionsMap.get(k) || k).replace(/^Warehouse\s+/i, ''));
        const critByWh = warehouseSummary.map(item => item.critical || 0);
        const lowByWh = warehouseSummary.map(item => item.low || 0);
        const normByWh = warehouseSummary.map(item => item.normal || 0);

        renderChart('overviewWarehouseChart', {
          type: 'bar',
          data: {
            labels: whLabels,
            datasets: [
              { label: translateText('Critical', state.language), data: critByWh, backgroundColor: '#D62828', borderRadius: 4 },
              { label: translateText('Low', state.language), data: lowByWh, backgroundColor: '#6B7280', borderRadius: 4 },
              { label: translateText('Normal', state.language), data: normByWh, backgroundColor: '#D1D5DB', borderRadius: 4 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: 'y',
            scales: {
              x: {
                stacked: true,
                beginAtZero: true,
                ticks: {
                  color: state.theme === 'dark' ? '#E5E7EB' : '#6B7280',
                  precision: 0,
                  callback: value => Number(value).toLocaleString()
                },
                grid: { color: state.theme === 'dark' ? '#374151' : '#F3F4F6' }
              },
              y: {
                stacked: true,
                grid: { display: false },
                ticks: { color: state.theme === 'dark' ? '#F9FAFB' : '#374151', font: { family: 'Inter', size: 11, weight: '600' } }
              }
            },
            plugins: {
              legend: {
                position: 'bottom',
                labels: {
                  color: state.theme === 'dark' ? '#F9FAFB' : '#374151',
                  font: { family: 'Inter', size: 11, weight: '600' },
                  usePointStyle: true
                }
              },
              tooltip: {
                callbacks: {
                  label: context => {
                    const unit = state.language === 'id' ? 'item' : 'items';
                    return `${context.dataset.label}: ${Number(context.parsed.x).toLocaleString()} ${unit}`;
                  }
                }
              }
            }
          }
        });

        const monthlyTotals = new Map((summary.byMonth || [])
          .filter(item => item.year === Number(state.analyticsYear))
          .map(item => [item.month, item.quantity]));
        const monthlyUsage = MONTH_LABELS.map((_, monthIndex) =>
          Number(monthlyTotals.get(monthIndex + 1)) || 0
        );

        const isDark = state.theme === 'dark';
        const usageCtx = document.getElementById('overviewUsageChart').getContext('2d');
        const usageGradient = usageCtx.createLinearGradient(0, 0, 0, 220);
        usageGradient.addColorStop(0, 'rgba(214, 40, 40, 0.22)');
        usageGradient.addColorStop(1, 'rgba(214, 40, 40, 0.02)');
        renderChart('overviewUsageChart', {
          type: 'line',
          data: {
            labels: MONTH_LABELS,
            datasets: [{
              label: translateText('Usage', state.language),
              data: monthlyUsage,
              borderColor: '#D62828',
              backgroundColor: usageGradient,
              fill: true,
              tension: 0.38,
              borderWidth: 2,
              pointRadius: 3,
              pointHoverRadius: 5,
              pointBackgroundColor: isDark ? '#1F2937' : '#FFFFFF',
              pointBorderColor: '#D62828',
              pointBorderWidth: 2
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
              x: {
                grid: { display: false },
                ticks: { color: isDark ? '#E5E7EB' : '#6B7280', font: { family: 'Inter', size: 10, weight: '600' } }
              },
              y: {
                beginAtZero: true,
                border: { display: false },
                ticks: { color: isDark ? '#CBD5E1' : '#9CA3AF', font: { family: 'Inter', size: 10 } },
                grid: { color: isDark ? '#374151' : '#F3F4F6', drawTicks: false }
              }
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                backgroundColor: '#1F2937',
                titleFont: { family: 'Inter', size: 11, weight: '700' },
                bodyFont: { family: 'Inter', size: 11 },
                padding: 10,
                cornerRadius: 8,
                displayColors: false
              }
            }
          }
        });

        const priorityItems = state.watchlistRecords
          .slice()
          .sort((a, b) => (a.status === 'Critical' ? -1 : 1));

        const tbody = document.getElementById('overviewWatchlistBody');
        if (priorityItems.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" class="py-6 px-4 text-center text-xs text-[#6B7280]">No Critical or Low items in the current filter scope.</td></tr>`;
        } else {
          tbody.innerHTML = priorityItems.map(item => `
            <tr class="hover:bg-[#F8F9FA] ${item.status === 'Critical' ? 'border-l-4 border-l-[#DC2626]' : item.status === 'Low' ? 'stock-row-accent-low' : 'border-l-4 border-l-[#22C55E]'}">
              <td class="py-2.5 px-4 font-medium text-[#1F2937] whitespace-nowrap">${escapeHtml(item.plantName)}</td>
              <td class="py-2.5 px-4 text-[#374151] whitespace-nowrap">${escapeHtml(item.warehouseName)}</td>
              <td class="py-2.5 px-4 font-bold text-[#1F2937] tabular-nums whitespace-nowrap">${escapeHtml(item.materialCode)}</td>
              <td class="py-2.5 px-4 text-[#374151]">${escapeHtml(item.materialName)}</td>
              <td class="py-2.5 px-4 text-right font-extrabold text-[#D62828] tabular-nums">${item.currentStock.toLocaleString()}</td>
              <td class="py-2.5 px-4 text-right text-[#6B7280] tabular-nums">${getEffectiveThresholds(item, state.stockRules).reorderLevel ?? '-'}</td>
              <td class="py-2.5 px-4 text-right text-[#6B7280] tabular-nums">${getEffectiveThresholds(item, state.stockRules).minStock ?? '-'}</td>
              <td class="py-2.5 px-4 text-right text-[#6B7280] tabular-nums">${item.leadTimeDays}d</td>
              <td class="py-2.5 px-4 whitespace-nowrap">${getStatusBadgeHTML(item.status)}</td>
            </tr>
          `).join('');
        }
      }

      /* -------------------- VIEW 2: EXACT API FIELD MONITORING TABLE -------------------- */
      function getFilteredAndSortedTableRecords() {
        const search = state.tableSearch.trim().toLocaleLowerCase();
        const records = getGlobalFilteredRecords().filter(record =>
          (state.tableStatus === 'ALL' || record.status === state.tableStatus) &&
          (state.tableCategory === 'ALL' || record.materialCategory === state.tableCategory) &&
          (!search || record._searchText.includes(search))
        );
        const direction = state.sortDirection === 'asc' ? 1 : -1;
        return records.sort((a, b) => {
          const left = state.sortColumn === 'status' ? a.status : a._raw[state.sortColumn];
          const right = state.sortColumn === 'status' ? b.status : b._raw[state.sortColumn];
          const leftNumber = parseNumberSafe(left);
          const rightNumber = parseNumberSafe(right);
          if (leftNumber !== null && rightNumber !== null) {
            return (leftNumber - rightNumber) * direction;
          }
          return String(left ?? '').localeCompare(String(right ?? ''), undefined, {
            numeric: true,
            sensitivity: 'base'
          }) * direction;
        });
      }

      function renderMonitoringTable() {
  const cols = state.dynamicColumns;
  const thead = document.getElementById('monitoringTableHead');
  const subtitle = document.getElementById('monitoringSchemaSubtitle');
  const colCounter = document.getElementById('tableColumnCounter');

  const roleHints = [];
  if (state.schemaRoles?.idField) roleHints.push(`ID: ${state.schemaRoles.idField}`);
  if (state.schemaRoles?.nameField) roleHints.push(`Label: ${state.schemaRoles.nameField}`);
  if (state.schemaRoles?.categoryField) roleHints.push(`Group: ${state.schemaRoles.categoryField}`);
  subtitle.textContent = state.language === 'id'
    ? `Snapshot stok MB52 saat ini • Urutan ${cols.length} kolom mengikuti seluruh field data${roleHints.length ? ' • Terdeteksi otomatis (' + roleHints.join(' | ') + ')' : ''}`
    : `Current MB52 stock snapshot • Column order follows all ${cols.length} inventory data fields${roleHints.length ? ' • Auto-detected (' + roleHints.join(' | ') + ')' : ''}`;
  if (colCounter) colCounter.textContent = state.language === 'id'
    ? `${cols.length} field data`
    : `${cols.length} data fields`;

  
  thead.innerHTML = `
    <tr class="text-[11px] font-bold uppercase tracking-wider text-[#374151]">
      <th class="sticky-col-left py-3 px-3 text-center whitespace-nowrap text-[#6B7280] border-r border-[#E5E7EB]">No</th>
      ${cols.map(col => {
        const isSorted = state.sortColumn === col;
        const indicator = isSorted ? (state.sortDirection === 'asc' ? '↑' : '↓') : '↕';
        return `
          <th class="sortable py-3 px-3.5 whitespace-nowrap border-r border-[#F3F4F6]" data-sort="${escapeHtml(col)}" title="Inventory field: ${escapeHtml(col)}">
            <div class="flex items-center justify-between gap-2">
              <span>${escapeHtml(formatColumnTitle(col))}</span>
              <span class="sort-indicator ${isSorted ? 'text-[#D62828]' : 'text-[#6B7280]'}">${indicator}</span>
            </div>
            <div class="text-[9px] font-mono font-normal lowercase text-[#6B7280] mt-0.5">${escapeHtml(col)}</div>
          </th>
        `;
      }).join('')}
      <th class="sortable py-3 px-3.5 whitespace-nowrap" data-sort="status">
        <div class="flex items-center justify-between gap-2">
          <span>Stock Status</span>
          <span class="sort-indicator ${state.sortColumn === 'status' ? 'text-[#D62828]' : 'text-[#6B7280]'}">${state.sortColumn === 'status' ? (state.sortDirection === 'asc' ? '↑' : '↓') : '↕'}</span>
        </div>
        <div class="text-[9px] font-normal lowercase text-[#6B7280] mt-0.5">evaluated</div>
      </th>
      <th class="sticky-col-right py-3 px-3.5 text-center whitespace-nowrap border-l border-[#E5E7EB]">Action</th>
    </tr>
  `;

  thead.querySelectorAll('th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.getAttribute('data-sort');
      if (state.sortColumn === col) {
        state.sortDirection = state.sortDirection === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortColumn = col;
        state.sortDirection = 'asc';
      }
      renderMonitoringTable();
    });
  });

  const filteredRows = getFilteredAndSortedTableRecords();
  const totalRows = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / state.pageSize));
  state.totalPageCount = totalPages;
  if (state.currentPage > totalPages) state.currentPage = totalPages;
  const startIdx = (state.currentPage - 1) * state.pageSize;
  const pageRows = filteredRows.slice(startIdx, startIdx + state.pageSize);
  const tbody = document.getElementById('monitoringTableBody');

  if (state.tableLoading) {
    tbody.innerHTML = `<tr><td colspan="${cols.length + 3}" class="py-8 px-4 text-center text-xs text-[#6B7280]">Loading inventory page...</td></tr>`;
  } else if (pageRows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${cols.length + 3}" class="py-8 px-4 text-center text-xs text-[#6B7280]">Tidak ada data yang cocok dengan filter atau kata kunci pencarian.</td></tr>`;
  } else {
    tbody.innerHTML = pageRows.map((r, idx) => {
      const rawObj = r._raw || {};
      const rowBgClass = r.status === 'Critical'
        ? 'bg-[#FEF2F2]'
        : r.status === 'Low'
          ? 'stock-row-low'
          : r.status === 'Normal'
            ? 'bg-[#F0FDF4]'
        : 'bg-white';
      const rowAccent = r.status === 'Critical'
        ? 'border-l-4 border-l-[#DC2626]'
        : r.status === 'Low'
          ? 'stock-row-accent-low'
          : r.status === 'Normal'
            ? 'border-l-4 border-l-[#22C55E]'
          : 'border-l-4 border-l-transparent';

      const cellsHtml = cols.map(col => {
        const val = rawObj[col];
        const isEmpty = val === null || val === undefined || String(val).trim() === '';
        const parsedNum = !isEmpty ? parseNumberSafe(val) : null;
        const isNumeric = parsedNum !== null && state.schemaRoles?.numericFields?.has(col);
        const displayVal = isEmpty
          ? '-'
          : (isNumeric ? parsedNum.toLocaleString() : escapeHtml(String(val)));
        return `<td class="py-2.5 px-3.5 border-b border-[#E5E7EB] border-r border-[#F3F4F6] ${isNumeric ? 'text-right tabular-nums font-semibold' : ''} text-[#1F2937] whitespace-nowrap">${displayVal}</td>`;
      }).join('');

      return `
        <tr class="hover:bg-[#F8F9FA] ${rowBgClass}">
          <td class="sticky-col-left py-2.5 px-3 text-center text-[#6B7280] tabular-nums whitespace-nowrap border-b border-[#E5E7EB] border-r border-[#E5E7EB] ${rowAccent}">${startIdx + idx + 1}</td>
          ${cellsHtml}
          <td class="py-2.5 px-3.5 whitespace-nowrap border-b border-[#E5E7EB]">${getStatusBadgeHTML(r.status)}</td>
          <td class="sticky-col-right py-2.5 px-3.5 text-center whitespace-nowrap border-b border-[#E5E7EB] border-l border-[#E5E7EB]">
            <button type="button" data-inspect-code="${escapeHtml(r.materialCode)}" data-inspect-row="${r._rowIndex}"
              class="inspect-material-btn px-2.5 py-1 rounded border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#374151]">
              Details
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const fromNum = totalRows === 0 ? 0 : startIdx + 1;
  const toNum = Math.min(totalRows, startIdx + pageRows.length);
  document.getElementById('paginationSummary').textContent = `Showing ${fromNum} to ${toNum} of ${totalRows} records`;
  document.getElementById('pageIndicator').textContent = `Page ${state.currentPage} of ${totalPages}`;
  document.getElementById('prevPageBtn').disabled = state.currentPage <= 1;
  document.getElementById('nextPageBtn').disabled = state.currentPage >= totalPages;
}

      function renderAnalyticsView() {
        const isDark = state.theme === 'dark';
        const summary = state.dashboardSummary || {};
        const year = Number(state.analyticsYear);
        const previousYear = year - 1;
        const monthFilter = state.analyticsMonth;
        const isMonthIncluded = item =>
          monthFilter === 'ALL' || item.month === Number(monthFilter) + 1;

        const selectedYearMonthly = Array(12).fill(0);
        const previousYearMonthly = Array(12).fill(0);
        (summary.byMonth || []).forEach(item => {
          if (item.year === year) selectedYearMonthly[item.month - 1] = Number(item.quantity) || 0;
          if (item.year === previousYear) previousYearMonthly[item.month - 1] = Number(item.quantity) || 0;
        });

        document.getElementById('chart1Subtitle').textContent =
          `Fiscal Year ${year} monthly consumption vs ${previousYear} benchmark`;

        renderChart('chartMonthlyTrend', {
          type: 'line',
          data: {
            labels: MONTH_LABELS,
            datasets: [
              {
                label: `FY ${year} Consumption`,
                data: selectedYearMonthly,
                borderColor: '#D62828',
                backgroundColor: 'rgba(214, 40, 40, 0.12)',
                borderWidth: 2.5,
                pointBackgroundColor: '#D62828',
                pointRadius: 3.5,
                fill: true,
                tension: 0.25
              },
              {
                label: `FY ${previousYear} Benchmark`,
                data: previousYearMonthly,
                borderColor: '#6B7280',
                backgroundColor: 'transparent',
                borderWidth: 2,
                borderDash: [5, 4],
                pointBackgroundColor: '#6B7280',
                pointRadius: 3,
                tension: 0.25
              }
            ]
          },
          options: baseChartOptions()
        });

        const years = [2024, 2025, 2026];
        const yearTotals = years.map(targetYear => (summary.byMonth || [])
          .filter(item => item.year === targetYear && isMonthIncluded(item))
          .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0));

        renderChart('chartYoYComparison', {
          type: 'bar',
          data: {
            labels: ['2024', '2025', '2026 (YTD)'],
            datasets: [{
              label: translateText('Total Units Consumed', state.language),
              data: yearTotals,
              backgroundColor: ['#9CA3AF', '#4B5563', '#D62828'],
              borderRadius: 6
            }]
          },
          options: {
            ...baseChartOptions(),
            plugins: { legend: { display: false } }
          }
        });

        const frequentMaterials = summary.topFrequentMaterials || [];
        renderChart('chartTopFrequent', {
          type: 'bar',
          data: {
            labels: frequentMaterials.map(material => material.code),
            datasets: [{
              label: translateText('Withdrawal Frequency (Events)', state.language),
              data: frequentMaterials.map(material => material.frequency),
              backgroundColor: frequentMaterials.map((_, index) => index < 3 ? '#D62828' : '#6B7280'),
              borderRadius: 4
            }]
          },
          options: {
            ...baseHorizontalBarOptions(),
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  title: items => {
                    const material = frequentMaterials[items[0].dataIndex];
                    return `${material.code}: ${material.name}`;
                  }
                }
              }
            }
          }
        });

        const topMaterials = summary.topMaterials || [];
        renderChart('chartHighestConsumption', {
          type: 'bar',
          data: {
            labels: topMaterials.map(material => material.code),
            datasets: [{
              label: state.language === 'id' ? `Unit Digunakan (${year})` : `Units Consumed (${year})`,
              data: topMaterials.map(material => material.quantity),
              backgroundColor: topMaterials.map((_, index) => index < 3 ? '#991B1B' : (isDark ? '#64748B' : '#374151')),
              borderRadius: 4
            }]
          },
          options: {
            ...baseHorizontalBarOptions(),
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  title: items => {
                    const material = topMaterials[items[0].dataIndex];
                    return `${material.code}: ${material.name}`;
                  }
                }
              }
            }
          }
        });

        const warehouseTotals = new Map();
        (summary.byStorageLocationMonth || []).forEach(item => {
          if (item.year === year && isMonthIncluded(item)) {
            warehouseTotals.set(item.storageLocation,
              (warehouseTotals.get(item.storageLocation) || 0) + (Number(item.quantity) || 0));
          }
        });
        const warehouseKeys = [...warehouseTotals.keys()];
        const palette = isDark
          ? ['#EF4444', '#94A3B8', '#CBD5E1', '#F87171', '#60A5FA', '#E5E7EB']
          : ['#D62828', '#374151', '#6B7280', '#991B1B', '#9CA3AF', '#1F2937'];

        renderChart('chartByWarehouse', {
          type: 'bar',
          data: {
            labels: warehouseKeys.map(key =>
              (state.warehouseOptionsMap.get(key) || key).replace(/^Warehouse\s+/i, '')),
            datasets: [{
              label: translateText('Units Consumed', state.language),
              data: warehouseKeys.map(key => warehouseTotals.get(key)),
              backgroundColor: warehouseKeys.map((_, index) => palette[index % palette.length]),
              borderRadius: 5
            }]
          },
          options: {
            ...baseChartOptions(),
            plugins: { legend: { display: false } }
          }
        });

        const plantTotals = new Map();
        (summary.byPlantMonth || []).forEach(item => {
          if (item.year === year && isMonthIncluded(item)) {
            plantTotals.set(item.plant,
              (plantTotals.get(item.plant) || 0) + (Number(item.quantity) || 0));
          }
        });
        const plantKeys = [...plantTotals.keys()];

        renderChart('chartByPlant', {
          type: 'doughnut',
          data: {
            labels: plantKeys.map(key => state.plantOptionsMap.get(key) || key),
            datasets: [{
              data: plantKeys.map(key => plantTotals.get(key)),
              backgroundColor: plantKeys.map((_, index) => palette[index % palette.length]),
              borderColor: isDark ? '#1F2937' : '#FFFFFF',
              borderWidth: 2
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '58%',
            plugins: {
              legend: {
                position: 'bottom',
                labels: {
                  color: state.theme === 'dark' ? '#F9FAFB' : '#374151',
                  font: { family: 'Inter', size: 11, weight: '600' },
                  usePointStyle: true
                }
              }
            }
          }
        });

        const plantDatasets = plantKeys.map((plant, index) => {
          const monthly = Array(12).fill(0);
          (summary.byPlantMonth || [])
            .filter(item => item.plant === plant && item.year === year)
            .forEach(item => {
              monthly[item.month - 1] = Number(item.quantity) || 0;
            });
          const color = palette[index % palette.length];
          return {
            label: state.plantOptionsMap.get(plant) || plant,
            data: monthly,
            borderColor: color,
            backgroundColor: color,
            borderWidth: 2.5,
            pointRadius: 3,
            tension: 0.25
          };
        });

        renderChart('chartPlantMonthlyCompare', {
          type: 'line',
          data: {
            labels: MONTH_LABELS,
            datasets: plantDatasets
          },
          options: baseChartOptions()
        });
      }

      function renderMaterialDetailsView() {
        const selectedCode = state.selectedDetailMaterial;
        const matchingRecords = state.detailRecords;
        if (matchingRecords.length === 0) return;

        const sample = matchingRecords[0];
        const combinedStock = matchingRecords.reduce((sum, r) => sum + r.currentStock, 0);

        document.getElementById('detailMatCode').textContent = sample.materialCode;
        document.getElementById('detailMatName').textContent = sample.materialName;
        document.getElementById('detailMatCategory').textContent = sample.materialCategory;
        document.getElementById('detailTotalStock').textContent = `${combinedStock.toLocaleString()} Units (${matchingRecords.length} Record${matchingRecords.length > 1 ? 's' : ''})`;

        const grid = document.getElementById('detailLocationsGrid');
        grid.innerHTML = matchingRecords.map(rec => {
          const eff = getEffectiveThresholds(rec, state.stockRules);
          const maxRef = eff.maxStock || Math.max(rec.currentStock * 2, 100);
          const pct = Math.min(100, Math.round((rec.currentStock / maxRef) * 100));
          const barColor = rec.status === 'Critical' ? 'bg-[#DC2626]' : rec.status === 'Low' ? 'bg-[#F59E0B]' : rec.status === 'Normal' ? 'bg-[#22C55E]' : 'bg-[#94A3B8]';

          const rawEntries = state.dynamicColumns
            .filter(col => rec._raw && Object.prototype.hasOwnProperty.call(rec._raw, col))
            .map(col => [col, rec._raw[col]]);

          const rawAttributesHtml = rawEntries.map(([k, v]) => `
            <div class="flex items-center justify-between gap-2 py-1 border-b border-[#F3F4F6] last:border-b-0 text-[11px]">
              <span class="text-[#6B7280] font-medium">${escapeHtml(formatColumnTitle(k))} <span class="font-mono text-[10px] text-[#6B7280]">(${escapeHtml(k)})</span></span>
              <span class="font-semibold text-[#1F2937] text-right">${v === null || v === undefined || v === '' ? '-' : escapeHtml(String(v))}</span>
            </div>
          `).join('');

          return `
            <div class="p-4 rounded-xl border border-[#E5E7EB] bg-white shadow-2xs">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="text-sm font-bold text-[#1F2937]">${escapeHtml(rec.plantName)}</div>
                  <div class="text-xs text-[#6B7280]">${escapeHtml(rec.warehouseName)}</div>
                </div>
                ${getStatusBadgeHTML(rec.status)}
              </div>

              <div class="mt-4">
                <div class="flex flex-wrap justify-between gap-2 text-xs mb-1 tabular-nums">
                  <span class="font-semibold text-[#374151]">Current: ${rec.currentStock.toLocaleString()}</span>
                  <span class="text-[#6B7280]">Min: ${eff.minStock !== null ? eff.minStock.toLocaleString() : '-'} • Normal: ${eff.normalStock !== null ? eff.normalStock.toLocaleString() : '-'} • Max: ${eff.maxStock !== null ? eff.maxStock.toLocaleString() : 'N/A'}</span>
                </div>
                <div class="w-full h-2.5 rounded-full bg-[#F3F4F6] overflow-hidden border border-[#E5E7EB]">
                  <div class="h-full ${barColor} rounded-full" style="width: ${pct}%"></div>
                </div>
              </div>

              <div class="mt-4 pt-3 border-t border-[#E5E7EB]">
                <div class="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] mb-1.5">
                  All Inventory Fields (${rawEntries.length} Fields)
                </div>
                <div class="pr-1">
                  ${rawAttributesHtml}
                </div>
              </div>
            </div>
          `;
        }).join('');

        const y2024 = Array(12).fill(0);
        const y2025 = Array(12).fill(0);
        const y2026 = Array(12).fill(0);
        matchingRecords.forEach(r => {
          for (let m = 0; m < 12; m++) {
            y2024[m] += r.monthlyUsage[2024][m] || 0;
            y2025[m] += r.monthlyUsage[2025][m] || 0;
            y2026[m] += r.monthlyUsage[2026][m] || 0;
          }
        });

        renderChart('materialDetailChart', {
          type: 'bar',
          data: {
            labels: MONTH_LABELS,
            datasets: [
              { label: translateText('2024 Usage', state.language), data: y2024, backgroundColor: '#D1D5DB', borderRadius: 3 },
              { label: translateText('2025 Usage', state.language), data: y2025, backgroundColor: '#6B7280', borderRadius: 3 },
              { label: translateText('2026 Usage (YTD)', state.language), data: y2026, backgroundColor: '#D62828', borderRadius: 3 }
            ]
          },
          options: baseChartOptions()
        });
      }

      function renderChart(canvasId, config) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        const chart = charts[canvasId];
        if (chart && chart.config.type === config.type) {
          chart.data = config.data;
          chart.options = config.options;
          chart.update('none');
          return;
        }
        if (chart) chart.destroy();
        charts[canvasId] = new Chart(canvas.getContext('2d'), config);
      }

      function baseChartOptions() {
        const isDark = state.theme === 'dark';
        return {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: isDark ? '#E5E7EB' : '#374151', font: { family: 'Inter', size: 11 } }
            },
            y: {
              beginAtZero: true,
              grid: { color: isDark ? '#374151' : '#F3F4F6' },
              ticks: { color: isDark ? '#CBD5E1' : '#6B7280', font: { family: 'Inter', size: 11 } }
            }
          },
          plugins: {
            legend: {
              position: 'bottom',
              labels: {
                color: isDark ? '#F9FAFB' : '#374151',
                font: { family: 'Inter', size: 11, weight: '600' },
                usePointStyle: true
              }
            }
          }
        };
      }

      function baseHorizontalBarOptions() {
        const isDark = state.theme === 'dark';
        return {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: isDark ? '#374151' : '#F3F4F6' },
              ticks: { color: isDark ? '#CBD5E1' : '#6B7280', font: { family: 'Inter', size: 11 } }
            },
            y: {
              grid: { display: false },
              ticks: { color: isDark ? '#F9FAFB' : '#1F2937', font: { family: 'Inter', size: 11, weight: '600' } }
            }
          }
        };
      }

      function exportToExcel(reportType) {
        if (!state.isConnected || state.records.length === 0) {
          showToast('Data inventory belum tersedia untuk di-export.');
          return;
        }
        if (typeof XLSX === 'undefined') {
          showToast('Excel export library is still loading. Please try again.');
          return;
        }

        const nowStr = formatTimestamp(new Date());
        const plantLabel = state.plantFilter === 'ALL'
          ? 'All Plants'
          : (state.plantOptionsMap.get(state.plantFilter) || state.plantFilter);
        const whLabel = state.warehouseFilter === 'ALL'
          ? 'All Warehouses'
          : (state.warehouseOptionsMap.get(state.warehouseFilter) || state.warehouseFilter);

        const metaRows = [
          ['MULTI-WAREHOUSE INVENTORY MONITORING REPORT'],
          ['Export Date & Time', nowStr],
          ['Active Plant Filter', plantLabel],
          ['Active Warehouse Filter', whLabel],
          ['Data Source', 'Local demo data'],
          []
        ];

        let sheetName = 'Inventory_Report';
        let headers = [];
        let dataRows = [];

        if (reportType === 'FILTERED' || reportType === 'ALL' || reportType === 'PLANT' || reportType === 'WAREHOUSE') {
          let dataset = state.records;
          if (reportType === 'FILTERED') {
            dataset = getFilteredAndSortedTableRecords();
            sheetName = 'Filtered_Inventory';
          } else if (reportType === 'ALL') {
            dataset = state.records;
            sheetName = 'All_Inventory';
          } else if (reportType === 'PLANT') {
            dataset = state.records.filter(r => state.plantFilter === 'ALL' || r.plantCode === state.plantFilter);
            sheetName = 'Plant_Inventory';
          } else if (reportType === 'WAREHOUSE') {
            dataset = state.records.filter(r => state.warehouseFilter === 'ALL' || r.warehouseCode === state.warehouseFilter);
            sheetName = 'Warehouse_Inventory';
          }

          const cols = state.dynamicColumns;
          headers = [...cols.map(c => formatColumnTitle(c)), 'Stock Status'];

          dataRows = dataset.map(r => {
            const rawObj = r._raw || {};
            const rowVals = cols.map(c => {
              const v = rawObj[c];
              if (v === null || v === undefined || v === '') return '';
              return v;
            });
            return [...rowVals, r.status];
          });
        } else if (reportType === 'HISTORICAL') {
          const dataset = getGlobalFilteredRecords();
          sheetName = 'Historical_Usage_2024_2026';
          headers = [
            'Plant Name', 'Warehouse Name', 'Material Code', 'Material Name', 'Category', 'Fiscal Year',
            ...MONTH_LABELS, 'Annual Total'
          ];
          [2024, 2025, 2026].forEach(yr => {
            dataset.forEach(r => {
              const mArr = r.monthlyUsage[yr] || Array(12).fill(0);
              const total = mArr.reduce((a, b) => a + b, 0);
              dataRows.push([
                r.plantName, r.warehouseName, r.materialCode, r.materialName, r.materialCategory, yr,
                ...mArr.map(Number), total
              ]);
            });
          });
        } else if (reportType === 'CONSUMPTION') {
          const dataset = getGlobalFilteredRecords();
          sheetName = 'Consumption_Ranking';
          const aggMap = new Map();
          dataset.forEach(r => {
            if (!aggMap.has(r.materialCode)) {
              aggMap.set(r.materialCode, {
                code: r.materialCode,
                name: r.materialName,
                category: r.materialCategory,
                freq: 0,
                u2024: 0,
                u2025: 0,
                u2026: 0
              });
            }
            const item = aggMap.get(r.materialCode);
            item.freq += r.usageFrequency;
            item.u2024 += r.monthlyUsage[2024].reduce((a, b) => a + b, 0);
            item.u2025 += r.monthlyUsage[2025].reduce((a, b) => a + b, 0);
            item.u2026 += r.monthlyUsage[2026].reduce((a, b) => a + b, 0);
          });

          const ranked = [...aggMap.values()].sort((a, b) => b.u2026 - a.u2026);
          headers = [
            'Rank', 'Material Code', 'Material Name', 'Category',
            'Usage Frequency Score', '2024 Total Usage', '2025 Total Usage', '2026 YTD Usage'
          ];
          dataRows = ranked.map((m, i) => [
            i + 1, m.code, m.name, m.category, m.freq, m.u2024, m.u2025, m.u2026
          ]);
        }

        const aoa = [...metaRows, headers, ...dataRows];
        const worksheet = XLSX.utils.aoa_to_sheet(aoa);
        worksheet['!cols'] = headers.map(h => ({ wch: Math.max(15, String(h).length + 4) }));

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

        const dateStamp = new Date().toISOString().slice(0, 10);
        const filename = `Inventory_${sheetName}_${dateStamp}.xlsx`;
        XLSX.writeFile(workbook, filename);

        showToast(`Exported ${filename} (${dataRows.length} rows).`);
      }

      function switchNavigation(viewName) {
        state.activeNav = viewName;

        document.querySelectorAll('.nav-item').forEach(btn => {
          const isTarget = btn.getAttribute('data-nav') === viewName;
          if (isTarget) {
            btn.className = 'nav-item w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm font-semibold bg-[#D62828] text-white transition-colors';
          } else {
            btn.className = 'nav-item w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm font-medium text-[#374151] hover:bg-[#F3F4F6] transition-colors';
          }
        });

        document.querySelectorAll('.view-section').forEach(sec => {
          sec.classList.add('hidden');
        });
        const targetSection = document.getElementById(`view-${viewName}`);
        if (targetSection) targetSection.classList.remove('hidden');
        if (viewName === 'maintenance' &&
            !document.getElementById('machineReliabilityPanel').classList.contains('hidden')) {
          window.dispatchEvent(new Event('machine-reliability-view-shown'));
        }

        closeMobileSidebar();

        if (state.isConnected) {
          if (viewName === 'overview') renderOverviewView();
          if (viewName === 'monitoring') renderMonitoringTable();
          if (viewName === 'analytics') renderAnalyticsView();
          if (viewName === 'details') renderMaterialDetailsView();
        }
      }

      function openMobileSidebar() {
        document.getElementById('sidebarDrawer').classList.remove('-translate-x-full');
        document.getElementById('sidebarBackdrop').classList.remove('hidden');
      }

      function closeMobileSidebar() {
        document.getElementById('sidebarDrawer').classList.add('-translate-x-full');
        document.getElementById('sidebarBackdrop').classList.add('hidden');
      }

      function initEventListeners() {
        window.addEventListener('resize', updateStickySidebarOffset);

        document.getElementById('languageToggleBtn').addEventListener('click', () => {
          applyLanguage(state.language === 'en' ? 'id' : 'en');
          renderAllViews();
        });
        document.getElementById('themeToggleBtn').addEventListener('click', () => {
          applyTheme(state.theme === 'dark' ? 'light' : 'dark');
          renderAllViews();
        });
        document.getElementById('detailMaterialSearch').addEventListener('input', e => {
          state.detailSearch = e.target.value;
          filterDetailMaterialOptions();
        });

        document.getElementById('manualSyncBtn').addEventListener('click', () => {
          reloadDemoData({ silentSuccessToast: false });
        });

        document.getElementById('reloadDemoDataBtn').addEventListener('click', () => {
          reloadDemoData({ silentSuccessToast: false });
        });

        document.querySelectorAll('.nav-item').forEach(btn => {
          btn.addEventListener('click', () => {
            switchNavigation(btn.getAttribute('data-nav'));
          });
        });

        document.querySelectorAll('[data-jump]').forEach(btn => {
          btn.addEventListener('click', () => {
            switchNavigation(btn.getAttribute('data-jump'));
          });
        });
        document.getElementById('monthlyUsageViewDetailsBtn').addEventListener('click', () => {
          switchNavigation('analytics');
          window.history.replaceState(null, '', '#net-material-usage-trend');
          requestAnimationFrame(() => {
            document.getElementById('net-material-usage-trend')
              .scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });

        document.getElementById('mobileMenuBtn').addEventListener('click', openMobileSidebar);
        document.getElementById('closeMobileMenuBtn').addEventListener('click', closeMobileSidebar);
        document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);
        document.getElementById('mobileControlsToggle').addEventListener('click', event => {
          const toggle = event.currentTarget;
          const isExpanded = toggle.getAttribute('aria-expanded') === 'true';
          toggle.setAttribute('aria-expanded', String(!isExpanded));
          document.getElementById('topAppHeader').classList.toggle('mobile-controls-open', !isExpanded);
        });

        document.getElementById('globalPlantFilter').addEventListener('change', e => {
          state.plantFilter = e.target.value;
          state.currentPage = 1;
          refreshDashboardViews();
        });

        document.getElementById('resetGlobalFiltersBtn').addEventListener('click', () => {
          state.plantFilter = 'ALL';
          state.warehouseFilter = 'ALL';
          document.getElementById('globalPlantFilter').value = 'ALL';
          state.currentPage = 1;
          refreshDashboardViews();
        });

        document.getElementById('tableSearchInput').addEventListener('input', e => {
          state.tableSearch = e.target.value;
          state.currentPage = 1;
          clearTimeout(state.tableSearchTimer);
          state.tableSearchTimer = setTimeout(loadMonitoringPage, 250);
        });

        document.getElementById('tableStatusFilter').addEventListener('change', e => {
          state.tableStatus = e.target.value;
          state.currentPage = 1;
          loadMonitoringPage();
        });

        document.getElementById('tableCategoryFilter').addEventListener('change', e => {
          state.tableCategory = e.target.value;
          state.currentPage = 1;
          loadMonitoringPage();
        });

        document.getElementById('pageSizeSelect').addEventListener('change', e => {
          state.pageSize = Number(e.target.value);
          state.currentPage = 1;
          loadMonitoringPage();
        });

        document.getElementById('prevPageBtn').addEventListener('click', () => {
          if (state.currentPage > 1) {
            state.currentPage--;
            if (state.tableRenderFrame) cancelAnimationFrame(state.tableRenderFrame);
            loadMonitoringPage();
          }
        });

        document.getElementById('nextPageBtn').addEventListener('click', () => {
          state.currentPage++;
          if (state.tableRenderFrame) cancelAnimationFrame(state.tableRenderFrame);
          loadMonitoringPage();
        });

        document.getElementById('monitoringTableBody').addEventListener('click', e => {
          const btn = e.target.closest('.inspect-material-btn');
          if (!btn) return;
          const code = btn.getAttribute('data-inspect-code');
          const rowIdx = Number(btn.getAttribute('data-inspect-row'));
          state.selectedDetailMaterial = code;
          state.selectedDetailRowIndex = Number.isNaN(rowIdx) ? null : rowIdx;
          document.getElementById('detailMaterialSelector').value = code;
          loadMaterialDetails(code);
          switchNavigation('details');
        });

        document.getElementById('detailMaterialSelector').addEventListener('change', e => {
          state.selectedDetailMaterial = e.target.value;
          loadMaterialDetails(state.selectedDetailMaterial);
        });

        const exportModal = document.getElementById('exportModal');
        document.getElementById('openExportModalBtn').addEventListener('click', () => {
          if (!state.isConnected) {
            showToast('Data inventory belum tersedia.');
            return;
          }
          document.getElementById('exportMetaPlant').textContent =
            state.plantFilter === 'ALL' ? 'All Plants' : (state.plantOptionsMap.get(state.plantFilter) || state.plantFilter);
          document.getElementById('exportMetaWarehouse').textContent =
            state.warehouseFilter === 'ALL' ? 'All Warehouses' : (state.warehouseOptionsMap.get(state.warehouseFilter) || state.warehouseFilter);
          document.getElementById('exportMetaSource').textContent = 'Local demo data';
          exportModal.classList.remove('hidden');
          exportModal.classList.add('flex');
        });

        const closeModal = () => {
          exportModal.classList.add('hidden');
          exportModal.classList.remove('flex');
        };
        document.getElementById('closeExportModalBtn').addEventListener('click', closeModal);
        document.getElementById('cancelExportBtn').addEventListener('click', closeModal);

        document.getElementById('confirmExportBtn').addEventListener('click', () => {
          const type = document.getElementById('exportReportType').value;
          exportToExcel(type);
          closeModal();
        });

        document.getElementById('openSettingsModalBtn').addEventListener('click', openStockSettingsModal);
        document.getElementById('closeSettingsModalBtn').addEventListener('click', closeStockSettingsModal);
        document.getElementById('closeSettingsFooterBtn').addEventListener('click', () => {
          closeStockSettingsModal();
          if (state.isConnected) renderAllViews();
        });
        document.getElementById('stockSettingsModal').addEventListener('click', e => {
          if (e.target.id === 'stockSettingsModal') closeStockSettingsModal();
        });

        document.getElementById('selectAllCategoriesBtn').addEventListener('click', () => {
          document.querySelectorAll('.stock-category-checkbox').forEach(cb => { cb.checked = true; });
        });

        document.getElementById('clearAllCategoriesBtn').addEventListener('click', () => {
          document.querySelectorAll('.stock-category-checkbox').forEach(cb => { cb.checked = false; });
        });

        document.getElementById('applyCheckedRuleBtn').addEventListener('click', () => {
          const checkedBoxes = [...document.querySelectorAll('.stock-category-checkbox:checked')];
          if (checkedBoxes.length === 0) {
            showToast('Centang minimal satu jenis barang terlebih dahulu.');
            return;
          }

          const minValRaw = document.getElementById('cfgMinStockInput').value.trim();
          const maxValRaw = document.getElementById('cfgMaxStockInput').value.trim();
          const normValRaw = document.getElementById('cfgNormalStockInput').value.trim();

          if (minValRaw === '' && maxValRaw === '' && normValRaw === '' && ropValRaw === '') {
            showToast('Isi minimal salah satu nilai Minimal Stock, Max Stock, atau Normal Stock.');
            return;
          }

          const minStock = minValRaw !== '' ? Number(minValRaw) : null;
          const maxStock = maxValRaw !== '' ? Number(maxValRaw) : null;
          const normalStock = normValRaw !== '' ? Number(normValRaw) : null;
          const reorderLevel = ropValRaw !== '' ? Number(ropValRaw) : (minStock !== null ? Math.floor(minStock * 0.5) : null);

          if ((minStock !== null && Number.isNaN(minStock)) ||
              (maxStock !== null && Number.isNaN(maxStock)) ||
              (normalStock !== null && Number.isNaN(normalStock)) ||
              (reorderLevel !== null && Number.isNaN(reorderLevel))) {
            showToast('Pastikan nilai stok berupa angka yang valid.');
            return;
          }

          if (minStock !== null && maxStock !== null && minStock > maxStock) {
            showToast('Minimal Stock tidak boleh lebih besar dari Max Stock.');
            return;
          }

          checkedBoxes.forEach(cb => {
            const catName = cb.value;
            const prev = state.stockRules[catName] || {};
            state.stockRules[catName] = {
              minStock: minStock !== null ? minStock : (prev.minStock ?? null),
              maxStock: maxStock !== null ? maxStock : (prev.maxStock ?? null),
              normalStock: normalStock !== null ? normalStock : (prev.normalStock ?? null),
              reorderLevel: reorderLevel !== null ? reorderLevel : (prev.reorderLevel ?? null)
            };
          });

          saveStockRulesToStorage(state.stockRules);
          recalculateAllRecordStatuses();
          renderStockSettingsModal();
          if (state.isConnected) renderAllViews();
          showToast(`Rule stok diterapkan ke ${checkedBoxes.length} jenis barang.`);
        });

        document.getElementById('resetAllRulesBtn').addEventListener('click', () => {
          state.stockRules = {};
          saveStockRulesToStorage(state.stockRules);
          recalculateAllRecordStatuses();
          renderStockSettingsModal();
          if (state.isConnected) renderAllViews();
          showToast('Semua rule jenis barang telah direset.');
        });

        document.getElementById('activeRulesList').addEventListener('click', e => {
          const editBtn = e.target.closest('.load-rule-btn');
          if (editBtn) {
            const cat = editBtn.getAttribute('data-load-rule');
            const rule = state.stockRules[cat];
            if (rule) {
              document.getElementById('cfgMinStockInput').value = rule.minStock ?? '';
              document.getElementById('cfgMaxStockInput').value = rule.maxStock ?? '';
              document.getElementById('cfgNormalStockInput').value = rule.normalStock ?? '';
              document.querySelectorAll('.stock-category-checkbox').forEach(cb => {
                cb.checked = (cb.value === cat);
              });
              showToast(`Memuat pengaturan "${cat}" ke form.`);
            }
            return;
          }

          const delBtn = e.target.closest('.delete-rule-btn');
          if (delBtn) {
            const cat = delBtn.getAttribute('data-delete-rule');
            delete state.stockRules[cat];
            saveStockRulesToStorage(state.stockRules);
            recalculateAllRecordStatuses();
            renderStockSettingsModal();
            if (state.isConnected) renderAllViews();
            showToast(`Rule "${cat}" dihapus.`);
          }
        });

        document.getElementById('exportFilteredBtn').addEventListener('click', () => {
          exportToExcel('FILTERED');
        });

        initializeInventorySummaryModal({
          getScopedRecords: getGlobalFilteredRecords,
          getAllRecords: () => state.records,
          getEffectiveThresholds: record => getEffectiveThresholds(record, state.stockRules),
          getPlantLabel: code => state.plantOptionsMap.get(code) || code,
          getStorageLabel: code => state.warehouseOptionsMap.get(code) || code
        });
      }

      initEventListeners();
      applyTheme(state.theme);
      applyLanguage(state.language);
      updateStickySidebarOffset();
      reloadDemoData({ silentSuccessToast: true });
}