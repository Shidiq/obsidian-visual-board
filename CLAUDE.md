# Visual Board

Plugin Obsidian: infinite canvas local-first di atas berkas `.canvas`. Spesifikasi lengkap: `PROMPT-visual-board.md`. Hasil verifikasi API: `docs/spike.md`.

Komunikasi dalam Bahasa Indonesia; kode, komentar, dan commit dalam bahasa Inggris. Perintah untuk pengguna harus kompatibel dengan fish.

## Batas keras

- `~/Documents/Second Brain` TERLARANG: jangan baca, tulis, symlink, atau pasang plugin di sana.
- Vault uji: `~/Documents/VaultTest-VisualBoard`.
- CLI `obsidian` memakai vault yang terakhir aktif jika target tidak disebut, dan aturan deny tidak membatasinya. Selalu pakai `vault="VaultTest-VisualBoard"`, dan setiap `eval` harus memeriksa `app.vault.getName()` dulu.
- Commit lokal kecil, jangan push. Berhenti di akhir setiap fase dan tunggu persetujuan.

## Keputusan final

1. Custom view sendiri; hanya API publik paket `obsidian`.
2. Jangan ambil alih ekstensi `.canvas`; buka lewat command dan menu "Open as Visual Board". Jangan override `canAcceptExtension`.
3. `.canvas` (JSON Canvas 1.0) adalah source of truth posisi dan relasi, dan selalu bisa dibuka di Canvas bawaan.
4. Isi catatan di `.md` (node `file`); kartu singkat dan checklist di node `text`.
5. Nested board = node `file` ke `.canvas` lain.
6. Tanpa sidecar (mengganti keputusan 6 di prompt, disetujui 2026-12-23). Data tanpa padanan JSON Canvas disimpan sebagai field berawalan `visualBoard` langsung di node, bernilai primitif supaya node tetap satu baris. Column ditandai `visualBoardColumn: true` di node `group`. Board harus tetap terbuka normal jika field itu hilang.
7. Posisi kamera di local storage Obsidian, bukan di vault.
8. TypeScript strict, esbuild, Vitest, npm. Tanpa framework UI dan runtime dependency.
9. `isDesktopOnly: false`, tetapi mobile hanya-baca (mengganti keputusan 9 di prompt, disetujui 2026-12-27). Di ponsel dan tablet plugin tidak pernah menulis ke vault; edit dilakukan di Canvas bawaan. Tanpa API Node/Electron di kode plugin.
10. Tanpa jaringan dan telemetry.
11. Column = node `group` biasa; anggota berkoordinat absolut, urutan dari `y`.
12. Unsorted = satu folder vault; isi folder adalah source of truth.

Jangan ubah keputusan ini tanpa persetujuan pengguna.

## Keamanan data (di atas fitur)

- Round-trip lossless: pertahankan field, tipe node, edge tak dikenal, dan urutan node. Jangan pernah membuat tipe node nonstandar, karena Canvas bawaan menghapusnya saat menyimpan edit.
- Membuka tanpa edit tidak menulis apa pun.
- Simpan dengan debounce lewat `Vault.process`; flush saat view ditutup dan plugin di-unload.
- Perubahan dari luar: tanpa edit lokal, muat ulang. Dengan edit lokal, simpan versi lokal sebagai `<nama>.conflict-<timestamp>.canvas`, muat versi disk, tampilkan Notice. Bandingkan hasil parse, bukan byte.
- JSON rusak: tampilkan error read-only, jangan ganti dengan board kosong.
- Snapshot sebelum tulisan pertama tiap board dibuka, maksimal 10 per board. Disimpan di folder plugin (`snapshots/<path board>/`), jadi lokal per perangkat selama folder konfigurasi tidak ikut disinkronkan.
- Hapus kartu hanya menghapus node. Jangan ubah frontmatter catatan yang sudah ada.
- Siklus nested board tidak boleh menyebabkan infinite loop.

## Arsitektur

- `src/core/`: logika murni, tidak boleh mengimpor `obsidian` (dijaga ESLint)
  - `canvas.ts`: parse, serialize, perbandingan isi
  - `model.ts`: operasi node dan edge, tidak memutasi input
  - `columns.ts`: penataan Column; `content.ts`: checklist, link, data drop
  - `geometry.ts`: kamera, resize, kurva edge
  - `keyboard.ts`: navigasi dan geser kartu lewat keyboard
  - `nesting.ts`: jejak board (aman terhadap siklus) dan pencarian; `paths.ts`: nama berkas yang masih kosong
  - `session.ts`: undo/redo (termasuk berkas yang ikut pindah), status dirty, deteksi konflik, rename
  - `sync.ts`: urutan simpan, muat ulang, salinan konflik, snapshot. Semua tulisan ke board lewat sini
- `src/obsidian/`: adapter vault, view, settings, commands
- `src/ui/`: render dan interaksi
  - `board-canvas.ts`: kamera, seleksi, gesture. Semua edit lewat `commit()`, yang juga menata Column. Mode baca (`host.readOnly`) punya gesture sendiri; `BoardView.change()` menolak semua edit di mode ini
  - `board-renderer.ts`: DOM node dan edge; `card-content.ts`: isi kartu; `inline-editor.ts`: edit teks; `unsorted-panel.ts`: panel Unsorted

## Jebakan yang sudah pernah terjadi

- Obsidian menampilkan setiap `aria-label` sebagai tooltip. Untuk area besar, pakai `aria-labelledby` ke teks tersembunyi.
- Setiap lapisan board butuh stacking context sendiri. Tanpa itu, Column menutupi kartunya.
- Area scroll di banyak kartu sekaligus memotong frame rate hingga setengahnya.
- Di mobile, geser board bisa ikut membuka sidebar Obsidian. Canvas bawaan dan mode baca mencegahnya dengan `data-ignore-swipe`.
- Nama berkas di macOS tidak membedakan huruf besar-kecil. Cek nama yang sudah dipakai lewat `vault.adapter.exists`, dan pindahkan berkas dengan `rename`: salin lalu hapus akan menghapus berkasnya sendiri.
- Isi kartu di luar layar belum tentu ada di DOM (`BoardRenderer` mengisinya saat kartu mendekati layar). Baca data dari board, bukan dari DOM.
- `openLinkText` memotong nama berkas di `#`. Untuk berkas yang ada, pakai `leaf.openFile`.

## Perintah

- `npm test`, `npm run lint`, `npm run typecheck`
- `npm run build`: type-check dan bundle ke `dist/`
- `npm run install-test`: build lalu salin ke vault uji. Muat ulang dengan `obsidian vault="VaultTest-VisualBoard" plugin:reload id=visual-board`
- Emulasi mobile: `obsidian vault="VaultTest-VisualBoard" dev:mobile on` (atau `off`)

Uji manual per fase: `docs/manual-tests.md`. Hasil ukur performa: `docs/performance.md`.

`typescript` di-pin ke 6.0.x karena `typescript-eslint` belum mendukung 7. `obsidian` di-pin ke 1.14.4 karena npm tidak punya 1.15.x dan aplikasi yang terpasang 1.15.1.
