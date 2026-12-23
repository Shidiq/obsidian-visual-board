# Spike Fase 0

Diuji 2026-12-23 di vault `VaultTest-VisualBoard`, macOS 27.3.1, Obsidian 1.15.1, type definitions `obsidian@1.14.4`.
Plugin uji: `spike/`. Fixture: `spike/fixtures/unknown-fields.canvas`.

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

## Konsekuensi desain

1. Plugin hanya boleh membuat empat tipe node standar. Data tambahan ditaruh sebagai field, bukan tipe baru.
2. Deteksi konflik membandingkan hasil parse, bukan byte. Jika tidak, normalisasi format oleh Canvas bawaan memicu konflik palsu.
3. Serializer meniru format Canvas bawaan agar diff dan sinkronisasi tidak berisik.
4. Rename mengubah `.canvas` dari luar view kita. Flush perubahan lokal sebelum memanggil `renameFile`; rename yang dipicu pengguna saat board masih dirty perlu ditangani agar tidak menjadi berkas konflik.
5. Pemindahan dari Unsorted beserta undo-nya harus tahan terhadap dialog yang belum dijawab.
6. Path yang tidak ditemukan ditampilkan sebagai kartu "missing", bukan dihapus.

## Masih asumsi

- Menu berkas: item terdaftar dan handler-nya bekerja lewat menu tiruan. Klik kanan di GUI belum diuji.
- Perilaku mobile dan versi Obsidian lain.
- Perilaku edit selain geser (hapus, resize, edit teks, undo) terhadap field tak dikenal.
- Kedua view membuka board yang sama dan mengedit bersamaan.
- Rename folder, dan rename saat core plugin Canvas dimatikan.
- Perilaku Remotely Save saat dua perangkat menyimpan board yang sama.

## Uji manual

1. Klik kanan `Boards/Main` di file explorer, pilih "Open as Visual Board". Harus muncul "6 nodes".
2. Dengan tab itu aktif, klik biasa `Boards/Cycle A`. Harus terbuka di Canvas bawaan.
