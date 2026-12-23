# Tugas: bangun plugin Obsidian "Visual Board" (MVP)

Bangun plugin Obsidian berisi *infinite canvas* yang *local-first*. Seluruh data tersimpan sebagai berkas biasa di vault.

Ada dua sumber inspirasi:
- **Milanote** untuk alur kerja: kumpulkan dulu di Unsorted, susun bebas di board, rapikan ke dalam Column, lalu pecah menjadi nested board.
- **visualOS** untuk model data: board dan dokumen adalah berkas nyata di disk.

Tiru konsepnya saja; jangan mengambil kode, ikon, nama merek, atau aset dari keduanya.

Berkomunikasilah dalam Bahasa Indonesia. Gunakan bahasa Inggris untuk kode, komentar, nama commit, dan istilah teknis.

## Lokasi

- Repo: direktori kerja saat ini
- Vault uji: `~/Documents/VaultTest-VisualBoard` (buat jika belum ada, isi dengan data contoh)
- Vault asli: `~/Documents/Second Brain` — **TERLARANG**. Jangan membaca, menulis, membuat symlink, atau memasang plugin di sana.

Lingkungan: macOS Apple Silicon, shell fish, editor Zed. Perintah yang harus saya jalankan sendiri harus kompatibel dengan fish.

## Keputusan yang sudah final

1. **Custom view sendiri.** Jangan melakukan patch pada view Canvas bawaan, karena API internalnya tidak terdokumentasi. Pakai hanya API publik dari paket `obsidian`.
2. **Jangan ambil alih ekstensi `.canvas`.** Klik biasa tetap membuka Canvas bawaan. View ini dibuka lewat command dan menu berkas "Open as Visual Board".
3. **`.canvas` adalah source of truth untuk posisi dan relasi**, sesuai JSON Canvas 1.0 (https://jsoncanvas.org/spec/1.0/). Berkas harus selalu bisa dibuka di Canvas bawaan.
4. **Isi catatan ada di `.md`**, dirujuk lewat node `file`. Kartu singkat dan checklist memakai node `text` berisi Markdown (`- [ ]`).
5. **Nested board** adalah node `file` yang menunjuk ke `.canvas` lain.
6. **Sidecar `<nama>.visual.json`** hanya untuk data yang tidak punya padanan di JSON Canvas. Wajib punya `schemaVersion` dan dikunci dengan node `id`. Buat hanya jika ada isinya. Jika sidecar hilang, board tetap terbuka normal.
7. **Posisi kamera** bersifat lokal per perangkat (local storage milik Obsidian), tidak ditulis ke vault, supaya tidak memicu konflik sinkronisasi.
8. **Stack:** TypeScript strict, esbuild, Vitest, npm. Tanpa framework UI dan tanpa runtime dependency. Render kartu dengan DOM + CSS transform, edge dengan SVG.
9. **Desktop dahulu** (`isDesktopOnly: true`), tetapi jangan memakai API Node atau Electron di kode plugin, supaya dukungan mobile bisa ditambahkan nanti.
10. **Tanpa akses jaringan dan tanpa telemetry.** Kartu link hanya menampilkan judul dan URL, tanpa mengambil preview.
11. **Column** adalah node `group` biasa. Anggotanya tetap node biasa dengan koordinat absolut di dalam batas group, sehingga Canvas bawaan menampilkannya dengan benar. Sidecar hanya menandai group mana yang berupa Column. Urutan anggota diturunkan dari posisi `y`.
12. **Unsorted** adalah satu folder vault yang bisa diatur di settings (default `Unsorted/`) dan tampil sebagai panel samping di semua board. Isi folder adalah source of truth, tanpa daftar terpisah. Obsidian Web Clipper cukup diarahkan ke folder ini; jangan membuat web clipper sendiri.

Jika menurutmu ada keputusan yang salah, sampaikan alasan dan buktinya sebelum menulis kode. Jangan mengubahnya diam-diam.

## Lingkup MVP

- Pan, zoom ke arah kursor, fit all
- Pilih satu atau banyak node, pindah, resize, hapus, duplikat
- Buat kartu teks, checklist yang bisa dicentang, catatan `.md` baru, dan board baru
- Drag berkas dari file explorer Obsidian ke board (`.md`, gambar, `.canvas`)
- Render Markdown di kartu, termasuk wikilink yang bisa diklik; edit teks dengan double-click
- Kartu link: tempel URL ke board untuk membuat node `link`
- Column: buat, beri judul, seret kartu masuk, keluar, dan ubah urutannya; kartu tersusun vertikal otomatis dan tinggi Column menyesuaikan
- Panel Unsorted: tampilkan isi folder, lalu seret item ke board. Berkas dipindah ke folder board lewat `FileManager.renameFile` supaya link tetap valid. Operasi ini harus bisa di-undo
- Edge antar-node: buat, hapus, beri label
- Masuk ke nested board dengan double-click, kembali lewat breadcrumb
- Undo/redo
- Pencarian teks pada board aktif dan board turunannya; memilih hasil akan memusatkan kamera
- Tampilan mengikuti tema Obsidian (CSS variables), terang dan gelap

**Di luar MVP, jangan dibuat:** freehand drawing, mindmap, grid container, color swatch, background remover, ekspor gambar/PDF, sinkronisasi Notion, kolaborasi, komentar, template gallery, web clipper sendiri, fitur AI.

## Keamanan data (prioritas di atas fitur)

Vault disinkronkan dengan Remotely Save (WebDAV) ke lima perangkat, sehingga berkas bisa berubah dari luar kapan saja.

- **Lossless round-trip:** field, tipe node, dan edge yang tidak dikenal harus dipertahankan. Urutan node juga dipertahankan karena menentukan z-index.
- Membuka board tanpa mengedit **tidak boleh** menulis apa pun ke disk.
- Simpan dengan debounce. Flush saat view ditutup dan saat plugin di-unload.
- Tulis lewat API Vault yang atomik (`Vault.process`), bukan read lalu modify terpisah.
- Jika berkas berubah dari luar:
  - tidak ada perubahan lokal → muat ulang
  - ada perubahan lokal → jangan menimpa; simpan versi lokal sebagai `<nama>.conflict-<timestamp>.canvas`, muat versi disk, lalu tampilkan Notice
- JSON rusak → tampilkan error dalam mode read-only; jangan pernah menggantinya dengan board kosong.
- Simpan snapshot sebelum tulisan pertama di setiap sesi, maksimal 10 per board, dengan command untuk memulihkannya.
- Menghapus kartu hanya menghapus node, bukan berkas `.md` atau gambarnya.
- Jangan menambah atau mengubah frontmatter pada catatan yang sudah ada.
- Saat board di-rename atau dipindah, sidecar harus ikut.
- Nested board yang membentuk siklus (A → B → A) tidak boleh menyebabkan infinite loop.

## Arsitektur

Pisahkan logika murni dari Obsidian agar bisa diuji tanpa menjalankan aplikasinya:

- `src/core/` — parser/serializer, model board, command undo/redo, geometri, deteksi konflik. Tidak boleh mengimpor `obsidian`.
- `src/obsidian/` — adapter vault, view, settings, commands
- `src/ui/` — render kartu, edge, interaksi pointer, breadcrumb

Bersihkan semua event listener dan `Component` saat view ditutup.

## Tahapan

Berhenti di akhir **setiap** fase. Laporkan hasilnya, lalu tunggu persetujuan saya.

**Fase 0 — Verifikasi, belum ada fitur**
1. Periksa versi Node, npm, git, dan Obsidian. Laporkan jika ada yang kurang; jangan memasang apa pun secara global tanpa izin.
2. Buat `.claude/settings.json` dengan aturan deny untuk Read dan Edit pada `~/Documents/Second Brain/**`.
3. Buktikan dengan plugin minimal di vault uji, bukan dari ingatan:
   - custom view bisa membuka `.canvas` tanpa mendaftarkan ekstensinya
   - apakah Canvas bawaan mempertahankan field yang tidak dikenal setelah menyimpan
   - apakah Obsidian memperbarui path di `.canvas` ketika catatan di-rename
4. Tulis hasilnya di `docs/spike.md`, tandai mana yang terverifikasi dan mana yang masih asumsi.
5. Tulis `CLAUDE.md` ringkas: keputusan final, aturan keamanan data, dan perintah build/test.

Jika langkah 3 perlu interaksi di GUI, beri saya langkah uji manual yang singkat dan tunggu hasilnya. Jangan mengarang hasil.

**Fase 1 — Core:** parser, serializer, model, undo/redo, deteksi konflik, beserta unit test.

**Fase 2 — View dasar:** render, pan/zoom, seleksi, pindah, resize, penyimpanan aman, konflik, snapshot.

**Fase 3 — Isi:** kartu teks, checklist, catatan, gambar, link, drag-and-drop, edge, Column.

**Fase 4 — Navigasi:** nested board, breadcrumb, pencarian, panel Unsorted.

**Fase 5 — Pengerasan:** uji performa, aksesibilitas keyboard dasar, README, dan cara instalasi manual.

## Definition of done

- `npm run build`, `npm run lint`, `npm run typecheck`, dan `npm test` lolos
- Ada test untuk: round-trip dengan field tak dikenal, JSON rusak, buka tanpa edit, konflik eksternal, siklus nested board, undo/redo, penataan Column, dan pemindahan item Unsorted ketika nama berkas sudah dipakai
- Board buatan plugin terbuka di Canvas bawaan tanpa kehilangan node atau edge
- Board uji berisi 300 node tetap lancar saat pan/zoom; laporkan angka hasil pengukurannya
- Setiap fase punya daftar uji manual maksimal 10 langkah

## Cara kerja

- Buat commit kecil per perubahan logis di repo lokal. Jangan push.
- Verifikasi API dari type definitions di `node_modules/obsidian` atau dokumentasi resmi, bukan dari ingatan.
- Jangan melemahkan atau menghapus test agar lolos.
- Bedakan dengan jelas apa yang sudah kamu jalankan dan apa yang belum diuji.
- Jika lingkup membesar, usulkan pemotongan, bukan penambahan.

Mulai dengan rencana singkat untuk Fase 0 dan sebutkan risiko terbesar yang kamu lihat. Setelah saya setujui, kerjakan Fase 0 saja.
