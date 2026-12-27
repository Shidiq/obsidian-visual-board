# Visual Board

Plugin Obsidian berupa *infinite canvas* yang *local-first*: kumpulkan bahan di Unsorted, susun bebas di board, rapikan ke dalam Column, lalu pecah menjadi nested board. Semua data adalah berkas biasa di vault Anda, tanpa akses jaringan dan tanpa telemetry.

- Board adalah berkas `.canvas` (JSON Canvas 1.0) dan selalu bisa dibuka di Canvas bawaan.
- Catatan tetap berkas `.md`. Kartu hanya merujuk ke sana.
- Klik biasa pada `.canvas` tetap membuka Canvas bawaan. Plugin tidak mengambil alih ekstensinya.

Butuh Obsidian 1.14.4 atau lebih baru. Di ponsel dan tablet, board hanya bisa dilihat; mengeditnya lewat Canvas bawaan.

## Instalasi lewat BRAT

1. Pasang dan aktifkan plugin **BRAT** dari Community plugins.
2. Jalankan command **BRAT: Plugins: Add a beta plugin for testing**.
3. Masukkan `Shidiq/obsidian-visual-board`, pilih versi terbaru, lalu aktifkan plugin.

BRAT mengambil berkas dari GitHub Release. Untuk merilis versi baru, naikkan `version` di `manifest.json`, jalankan `npm run build`, lalu buat release dengan tag yang sama persis (tanpa awalan `v`) berisi `dist/main.js`, `dist/manifest.json`, dan `dist/styles.css`.

## Instalasi manual

Butuh Node.js 24 dan npm. Dari folder repo:

```sh
npm install
npm run build
```

Salin hasilnya ke vault tujuan. Ganti path di baris pertama dengan vault Anda (sintaks fish):

```fish
set vault "$HOME/Documents/NamaVault"
mkdir -p "$vault/.obsidian/plugins/visual-board"
cp dist/main.js dist/manifest.json dist/styles.css "$vault/.obsidian/plugins/visual-board/"
```

Lalu di Obsidian: **Settings → Community plugins**, klik ikon refresh, dan aktifkan **Visual Board**. Untuk memperbarui, ulangi langkah di atas, lalu matikan dan aktifkan lagi plugin.

Sebelum memakainya di vault utama, buat cadangan vault dan coba dulu di vault uji.

## Memakai

Buka board lewat klik kanan berkas `.canvas` → **Open as Visual Board**, atau lewat command palette.

| Tindakan | Cara |
|---|---|
| Geser tampilan | Scroll, atau Space + seret |
| Zoom | Cubit trackpad, atau Cmd + scroll |
| Kartu teks baru | Klik dua kali di area kosong |
| Checklist, catatan, board, Column | Tombol di bawah |
| Edit teks, judul, atau label garis | Klik dua kali |
| Kartu link | Tempel alamat web |
| Tambah berkas vault | Seret dari file explorer |
| Hubungkan kartu | Pilih kartu, tarik titik di sisinya ke kartu lain |
| Masuk ke nested board | Klik dua kali kartu board; kembali lewat jejak di kiri atas |

### Keyboard

| Tombol | Fungsi |
|---|---|
| Enter | Pilih kartu terdekat; jika sudah terpilih, buka atau edit |
| Tab / Shift+Tab | Kartu berikutnya / sebelumnya. Setelah kartu terakhir, fokus pindah ke tombol |
| Panah (Shift: lebih jauh) | Geser kartu, atau geser tampilan jika tidak ada yang terpilih |
| Panah di dalam Column | Atas/bawah menukar urutan, kiri/kanan mengeluarkan kartu |
| Escape | Selesai mengedit, atau batalkan pilihan |
| Cmd+F | Cari di board ini dan board di dalamnya |
| Cmd+Z / Shift+Cmd+Z | Undo / redo |
| Cmd+A, Cmd+D, Delete | Pilih semua, duplikat, hapus |

Di Windows dan Linux, Cmd berarti Ctrl.

### Ponsel dan tablet

Buka board lewat menu berkas → **Open as Visual Board**. Mode ini hanya-baca: plugin tidak menulis apa pun ke vault.

| Tindakan | Cara |
|---|---|
| Geser tampilan | Satu jari |
| Zoom | Cubit dengan dua jari |
| Buka catatan atau nested board | Ketuk kartunya |
| Scroll kartu teks yang panjang | Ketuk kartunya, lalu geser isinya |
| Edit | Tombol pensil (**Edit in Canvas**) membuka board yang sama di Canvas bawaan |

Setelah mengedit, tekan tombol kembali Obsidian untuk melihat hasilnya di Visual Board. Panel Unsorted dan **Restore a snapshot** hanya ada di desktop.

### Unsorted

Panel kanan menampilkan isi satu folder vault (default `Unsorted`, bisa diganti di Settings). Arahkan Obsidian Web Clipper ke folder yang sama. Berkas yang dimasukkan ke board dipindah ke folder board, dan nama yang sudah dipakai diberi nomor. Undo mengembalikan kartu dan berkasnya sekaligus.

## Keamanan data

- Membuka board tanpa mengedit tidak menulis apa pun.
- Field dan tipe node yang tidak dikenal dipertahankan.
- Menghapus kartu tidak pernah menghapus berkasnya.
- Jika board berubah dari luar saat ada edit yang belum tersimpan, versi Anda disimpan sebagai `<nama>.conflict-<waktu>.canvas`.
- Berkas dengan JSON rusak ditampilkan sebagai error dan tidak ditimpa.
- Snapshot dibuat sebelum tulisan pertama setiap kali board dibuka, maksimal 10 per board. Pulihkan lewat command **Restore a snapshot**. Snapshot disimpan di folder plugin, jadi ikut hilang jika plugin di-uninstall.

## Batasan

- **Dua perangkat menyimpan board yang sama:** alat sinkronisasi yang menentukan versi pemenang. Plugin hanya melindungi edit yang belum tersimpan di perangkat ini.
- **"Reload app without saving"** bisa menghilangkan edit dari 1 detik terakhir.
- **Gambar atau embed dari internet** di dalam teks Markdown tetap dimuat oleh Obsidian sendiri, sama seperti di catatan biasa.
- **Riwayat undo** kosong setelah board ditutup atau dimuat ulang karena perubahan dari luar.
- **Tipe node nonstandar** bisa dihapus oleh Canvas bawaan saat board diedit di sana.
- **Column tidak merapikan diri di Canvas bawaan.** Kartu yang ditambah atau digeser di sana, termasuk dari ponsel, baru tertata saat board diedit lagi di Visual Board desktop.
- **Checkbox di kartu catatan** hanya bisa dilihat; yang bisa dicentang hanya checkbox di kartu teks.
- **Lewat keyboard**, garis penghubung belum bisa dibuat dan link di dalam kartu belum bisa dibuka.

## Pengembangan

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

`npm run install-test` memasang build ke `~/Documents/VaultTest-VisualBoard`. Struktur kode dan aturan proyek ada di [CLAUDE.md](CLAUDE.md), daftar uji manual di [docs/manual-tests.md](docs/manual-tests.md), hasil pengukuran di [docs/performance.md](docs/performance.md), dan perilaku Obsidian yang sudah diverifikasi di [docs/spike.md](docs/spike.md).
