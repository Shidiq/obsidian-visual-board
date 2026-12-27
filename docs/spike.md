# Spike Fase 0

Diuji 2026-12-23 di vault `VaultTest-VisualBoard`, macOS 27.3.1, Obsidian 1.15.1, type definitions `obsidian@1.14.4`.
Plugin uji: folder `spike/` di commit `a48dd29` (sudah dihapus). Fixture: `test/fixtures/unknown-fields.canvas`.

Cara uji: geser kartu dilakukan manual di GUI. Sisanya lewat `obsidian eval` yang berhenti jika nama vault bukan vault uji.

## Terverifikasi

### 1. Custom view tanpa mendaftarkan ekstensi

- `registerView` + `leaf.setViewState({ type, state: { file } })` membuka `.canvas` tanpa `registerExtensions`.
- Pembukaan normal (`leaf.openFile`) tetap memakai view `canvas` bawaan.
- View dan berkasnya pulih setelah `app:reload`, dan `view.file` mengikuti ketika board di-rename.
- **Jangan override `canAcceptExtension`.** Jika mengembalikan `true` untuk `canvas`, membuka board lain di tab yang sama ikut memakai view kita (melanggar keputusan 2). Tanpa override, board lain terbuka di Canvas bawaan.
- Membuka board di view spike tidak mengubah isi maupun mtime berkas.

### 2. Canvas bawaan dan data tak dikenal

| Data | Setelah satu kartu digeser |
|---|---|
| Field tak dikenal di root, node (termasuk objek bersarang), edge | Dipertahankan |
| Nilai `toEnd` tak dikenal | Dipertahankan |
| Node bertipe tak dikenal (`x-widget`) | **Dihapus dari disk**, tidak ditampilkan |
| Edge ke node tersebut | **Dihapus dari disk** |
| Urutan node | Kartu yang digeser pindah ke akhir (paling atas) |
| Urutan key dan format | Ditulis ulang: indent tab, umumnya satu node per baris, tanpa newline di akhir |

- **Menutup board tanpa edit pun bisa menulis.** Berkas yang formatnya belum normal ditulis ulang saat ditutup. Pada kasus ini node tak dikenal dan urutan node tetap utuh. Berkas yang sudah normal tidak ditulis.

### 3. Rename catatan dan path di `.canvas`

| Kasus | `.canvas` | Wikilink di `.md` |
|---|---|---|
| `FileManager.renameFile`, dialog belum dijawab | Sudah diperbarui | Belum |
| Jawaban "Do not update" | Diperbarui | Tidak |
| Jawaban "Just once" | Diperbarui | Diperbarui |
| Rename `.canvas` yang dirujuk board lain | Diperbarui | - |
| `mv` dari luar Obsidian | **Tidak diperbarui** | Tidak |

- Berlaku untuk board terbuka maupun tertutup. Pada board tertutup hanya path yang berubah; node tak dikenal tetap ada.
- Dengan setting bawaan (`alwaysUpdateLinks: false`), dialog "Update links" muncul jika ada link, dan promise `renameFile` menunggu jawabannya.

### 4. Temuan tambahan di Fase 1

- Canvas bawaan membuat board baru sebagai berkas **0 byte**, lalu menulis `{}` saat ditutup. String kosong adalah board kosong yang sah, bukan JSON rusak.
- Aturan formatnya: objek atau list ditulis satu baris, kecuali jika salah satu isinya objek, list, atau `null`.
- Edge tanpa `fromSide`/`toSide` dilengkapi dan berkasnya ditulis ulang saat ditutup. Edge buatan plugin harus selalu punya keduanya.
- Board keluaran serializer kita (10 node, 3 edge, termasuk field `visualBoardColumn`) tampil utuh di Canvas bawaan dan tidak ditulis ulang saat ditutup.

### 5. Temuan tambahan di Fase 2

- Event `rename` datang dulu, baru sekitar 0,5 detik kemudian Obsidian menulis path baru ke `.canvas`. `BoardSession.renamePath` menutup jendela ini supaya tidak dianggap konflik.
- `Vault.process` yang mengembalikan isi yang sama, atau melempar error, tidak menyentuh berkas maupun mtime.
- Menutup jendela memicu event `quit` dan menunggu penyimpanan selesai. Command bawaan "Reload app without saving" tidak memicunya, sehingga edit kurang dari 1 detik terakhir hilang.
- Variabel `--canvas-color-1` sampai `-6` berisi warna utuh di 1.14.4 dan 1.15.1, bukan triplet RGB.
- Canvas bawaan dan view kita bisa membuka board yang sama berdampingan: edit dari view kita langsung tampil di Canvas bawaan, dan menutupnya tidak merusak berkas. Node bertipe tak dikenal juga tetap ada, selama tidak ada edit di Canvas bawaan.

### 6. Temuan tambahan di Fase 3

- Drag dari file explorer membawa `text/plain` dan `text/uri-list` berisi satu alamat `obsidian://open?vault=…&file=…` per baris, juga untuk pilihan banyak berkas. Ekstensi `.md` tidak disertakan. `dragManager` internal tidak diperlukan.
- Event `drop` dan `dragover` sampai ke view tanpa dicegat Obsidian. Diuji dengan `DataTransfer` asli dari file explorer, tetapi gerakan drag-nya disimulasikan.

### 7. Temuan tambahan di Fase 4

- Berkas yang di-rename lewat `renameFile` sudah pindah sebelum dialog "Update links" dijawab. Kartu dari Unsorted ditambahkan begitu event `rename` datang, tanpa menunggu dialog. Diuji dengan dialog terbuka, termasuk untuk undo.
- `leaf.setViewState` dengan `state.trail` ikut masuk riwayat navigasi, sehingga tombol back Obsidian bekerja antar-board.
- Input lewat CDP macet selama jendela Obsidian tertutup jendela lain (`visibilityState: hidden`). Pastikan jendela vault uji terlihat sebelum uji otomatis.

### 8. Temuan untuk mode baca di mobile

Diuji 2026-12-27 di Obsidian 1.16.2, dengan emulasi mobile (390 × 844) dan event sentuh lewat CDP.

- `visualBoardColumn` dan `visualBoardTitle` bertahan di Canvas bawaan setelah edit teks, ganti label dan warna, resize, hapus kartu, dan tambah kartu. Edit dipicu lewat objek canvas internal, bukan lewat GUI.
- `leaf.openFile` dari view kita membuka board yang sama di Canvas bawaan, dan riwayat back mengembalikannya ke view kita.
- Obsidian mengabaikan geser untuk membuka sidebar jika elemennya punya `data-ignore-swipe`. Canvas bawaan memakainya juga.

## Konsekuensi desain

1. Plugin hanya boleh membuat empat tipe node standar. Data tambahan ditaruh sebagai field, bukan tipe baru.
2. Deteksi konflik membandingkan hasil parse, bukan byte. Jika tidak, normalisasi format oleh Canvas bawaan memicu konflik palsu.
3. Serializer meniru format Canvas bawaan agar diff dan sinkronisasi tidak berisik.
4. Rename mengubah `.canvas` dari luar view kita. Flush perubahan lokal sebelum memanggil `renameFile`; rename yang dipicu pengguna saat board masih dirty perlu ditangani agar tidak menjadi berkas konflik.
5. Pemindahan dari Unsorted beserta undo-nya harus tahan terhadap dialog yang belum dijawab.
6. Path yang tidak ditemukan ditampilkan sebagai kartu "missing", bukan dihapus.

## Masih asumsi

- Menu berkas lewat klik kanan di GUI (langkah 1 di `docs/manual-tests.md`).
- Perilaku dan performa di perangkat mobile asli, serta versi Obsidian lain.
- Perilaku undo di Canvas bawaan terhadap field tak dikenal.
- Mengedit board yang sama di kedua view dalam waktu kurang dari 1 detik.
- Rename folder, dan rename saat core plugin Canvas dimatikan.
- Perilaku Remotely Save saat dua perangkat menyimpan board yang sama.
