# Dasbor Pemantauan Inventaris

Frontend statis yang dibangun menggunakan HTML5, CSS3, dan modul ES bawaan peramban (browser). Demo ini tidak memerlukan runtime Node.js, tahap kompilasi frontend, backend, maupun basis data.

## Menjalankan demo

Buka `index.html` menggunakan ekstensi Live Server di VS Code, atau sajikan folder ini melalui server file statis yang dikonfigurasi untuk mengecualikan file tersembunyi seperti `.env`. Modul ES memerlukan protokol HTTP(S), sehingga membuka halaman secara langsung melalui skema `file://` tidak didukung.

Halaman ini menggunakan Chart.js, Lucide, dan SheetJS yang dimuat melalui CDN untuk keperluan pembuatan grafik, ikon, dan ekspor ke Excel. Koneksi internet diperlukan untuk memuat pustaka-pustaka tersebut serta fon Inter.

## Struktur Frontend

- `index.html` — markup dasbor dan referensi CDN
- `css/style.css` — utilitas CSS statis yang telah dikompilasi
- `css/responsive.css` — gaya khusus dasbor dan mode gelap (dark mode)
- `js/app.js` — titik masuk (entry point) untuk peramban
- `js/dashboard.js` — tampilan dan interaksi dasbor
- `js/inventory.js` — normalisasi inventaris, opsi pemfilteran, dan ringkasan
- `js/dummy-data.js` — catatan inventaris demo yang bersifat deterministik
- `js/sap-data.js` — simulasi snapshot MB52, pergerakan barang, pembelian, data induk material (material master), permintaan pemeliharaan, dan notifikasi
- `js/operations.js` — tampilan untuk pergerakan barang, pembelian, pemeliharaan, klasifikasi material, dan notifikasi (dengan fitur penomoran halaman/paginasi)
- `js/feature-operations.js` — modal interaktif untuk Permintaan Pembelian (Purchase Requisition/PR), Rencana Pemeliharaan, dan data induk karyawan yang disimpan secara persisten di `localStorage`
- `js/machine-reliability.js` — memuat lembar kerja `Callsystem_Reliability` untuk tampilan Keandalan Mesin (Machine Reliability) dan Pemantauan Sistem Panggilan (Call System Monitoring)
- `js/usage-trends.js` — grafik penggunaan bersih harian, mingguan, bulanan, dan tahunan
- `js/inventory-analytics.js` — grafik demo mengenai usia inventaris (inventory-aging), klasifikasi pergerakan, dan saldo stok
- `js/api.js` — batasan akses data (data access boundary) Saat ini menyajikan data tiruan (dummy) lokal:
- `js/language.js` dan `js/theme.js` — preferensi bahasa (`EN`/`ID`) dan tema (`light`/`dark`) yang tersimpan
- `assets/images/` — gambar merek untuk dasbor
- `Data_dashboard.xlsx` — buku kerja referensi contoh

Demo deterministik ini mencakup 120 material yang tersebar dalam 240 baris kombinasi material/pabrik/lokasi penyimpanan (melibatkan 2 pabrik dan 1 gudang), baris pergerakan barang yang saling terkait, cuplikan data MB52, serta simulasi pesanan pembelian (purchase order). Kuantitas dalam cuplikan inventaris disesuaikan dengan stok awal ditambah pergerakan barang; transaksi pembalikan (reversal) dengan kode 102/202 akan meniadakan transaksi aslinya. Pesanan pembelian yang berstatus terbuka (open) tidak menambah jumlah stok, dan permintaan pemeliharaan (maintenance request) tidak mengurangi jumlah stok tersebut.

Dasbor ini mencakup:

- Gambaran Umum & Aturan Stok — Kartu KPI, grafik kesehatan/usia/pergerakan/penggunaan/kategori stok, daftar pantauan stok kritis & rendah, serta modal pengaturan Aturan Stok & Daftar Periksa yang ditampilkan berdampingan (`Rule Aktif Tersimpan`). Analisis usia dan pergerakan stok ditandai sebagai DEMO; lot penerimaan dengan usia stok awal yang tidak diketahui tidak dimasukkan ke dalam kategori usia stok.
- Pergerakan Barang — Tren pergerakan inventaris dan saldo stok historis dengan filter berdasarkan pabrik, gudang, material, dan periode. Pembatalan GR/GI (penerimaan/pengeluaran barang) akan mengimbangi pergerakan aslinya; saldo stok dihitung mulai dari stok awal, dan kuantitas tetap dipisahkan berdasarkan satuan ukurannya.
- Analisis Penggunaan — Tren penggunaan bersih berdasarkan periode (`harian`, `mingguan`, `bulanan`, `tahunan`), perbandingan tahun-ke-tahun (YoY), daftar material yang paling sering digunakan/dikonsumsi, serta perbandingan antar-pabrik, yang disajikan menggunakan Chart.js dengan dukungan mode gelap (dark mode).
- Kebutuhan Pembelian & Pemeliharaan — Tabel pesanan pembelian (PO) dan permintaan pemeliharaan yang dilengkapi dengan fitur penomoran halaman (pagination), pembuatan permintaan pembelian (PR) lokal (`Add PR`), penjadwalan rencana pemeliharaan/reservasi material (`Add Plan`), serta data induk karyawan (`Employees`).
- Keandalan Mesin & Pemantauan Sistem Panggilan (Call System) — Agregat bulanan untuk sistem panggilan, data induk mesin, dan ringkasan mesin dengan performa terburuk (untuk bulan April) dimuat dari file `Data_dashboard.xlsx`. Riwayat insiden sistem panggilan untuk setiap mesin akan tetap kosong kecuali jika terdapat data catatan panggilan individu. Modul pemuat data keandalan mesin diisolasi dalam file `js/machine-reliability.js` agar dapat diganti dengan sumber data backend atau API yang disepakati di kemudian hari.
- Notifikasi — Notifikasi yang dikategorikan berdasarkan status (sudah/belum dibaca) dengan indikator jumlah notifikasi yang belum dibaca, filter kategori dan status baca, opsi untuk mengubah status baca/belum dibaca per item, fitur "Tandai semua sebagai sudah dibaca" atau "Tandai semua sebagai belum dibaca", penghapusan notifikasi (secara selektif maupun massal), serta fitur "Pulihkan notifikasi".
- Lead Time Trend — Pemantauan PR/PO yang berjalan, Actual/Estimated/Target Lead Time, pencapaian target per material, klasifikasi Standard/Special, monitoring rare usage dan lonjakan GI, serta rekomendasi replenishment. Data diambil dari snapshot SAP-style demo dan PR lokal (`localStorage`). Target per material dapat dikonfigurasi dari tabel Material Lead Time Analysis. Ini adalah integrasi frontend demo: PR yang dibuat melalui Add PR langsung masuk ke Running PR Monitor, tetapi penyediaan hubungan PR–PO–GR, SAP pipeline, dan pencatatan transaksi aktual masih memerlukan API/backend yang belum tersedia.
- Responsivitas & Dukungan Tema — Bilah sisi (sidebar) yang tetap tampil pada layar dengan lebar ≥ 1024px, kontrol bilah atas (topbar) yang dapat diciutkan (fitur `Filters`) pada layar dengan lebar < 1440px, modal yang dapat ditutup dengan mengeklik area di luar jendela modal, opsi bahasa (Inggris/Indonesia), ekspor data ke Excel melalui SheetJS, serta dukungan mode terang (light mode) dan mode gelap (dark mode). Seluruh tabel dan operasi berjalan secara lokal di dalam peramban (browser); tidak ada data SAP nyata atau integrasi langsung ke sistem SAP yang digunakan. Setelah backend siap, ganti sumber data di `js/api.js` dengan panggilan API backend yang telah disepakati. Jangan menghubungkan frontend ini secara langsung ke SAP.

## Pemetaan dan kebutuhan backend Lead Time

Perhitungan produksi belum boleh memulai dari tanggal PO atau menetapkan target 14 hari. Kontrak API/backend berikut diperlukan untuk menghubungkan transaksi secara tepat:

- PR karyawan: nomor PR, item PR, tanggal PR, dan tanggal yang tercatat di SAP.
- PR Portal: nomor dan tanggal sebagai atribut pendukung, bukan titik awal Lead Time.
- Jalur pengadaan: status dan relasi LPS/Ringi; jalur Requisitioner harus dapat ditandai sehingga tidak mengharuskan tahap LPS/Ringi.
- PO: nomor, tanggal, item PO, kuantitas pesanan, supplier, dan relasi ke PR karyawan/item yang benar-benar tersedia.
- GR: tanggal posting, nomor/item material document, kuantitas bersih, tipe movement, serta referensi reversal/`reversalOf`/`reversedBy`.
- Satu record analitik wajib unik per `PR item + material + PO item + transaksi pengadaan`; satu PR dengan beberapa material tidak boleh dihitung sebagai satu Lead Time gabungan.
- Tanggal selesai ditentukan dari akumulasi GR movement 101 dikurangi pembatalan yang relevan sampai kuantitas bersih memenuhi kuantitas yang diminta.
- Distribusi, median, rata-rata, minimum, maksimum, YoY, running PR, dan drill-down harus memakai data backend yang sama dan memfilter periode/Plant/material secara konsisten.

Jika atribut ini belum tersedia dari API SAP, frontend harus menampilkan **Not available** dan backend harus mendokumentasikan field apa yang masih dibutuhkan. Jangan mengisi atribut yang hilang dengan tanggal PO, tanggal Portal, atau nilai Lead Time asumsi.
