# Performa

Diukur 2026-12-23 di MacBook dengan Apple M5, macOS 27.3.1, Obsidian 1.15.1, layar 60 Hz, area board sekitar 440 × 720 px dengan panel Unsorted terbuka.

Board uji: 300 node (147 teks Markdown, 88 catatan `.md`, 30 gambar, 30 link, 5 Column) dan 150 edge, sekitar 5.900 elemen DOM.

| Skenario | fps | Frame p95 | Frame terlama |
|---|---|---|---|
| Pan, seluruh board terlihat | 60 | 16,8 ms | 17,8 ms |
| Pan, zoom 100% | 60 | 17,7 ms | 17,7 ms |
| Zoom, seluruh board terlihat | 60 | 17,2 ms | 17,7 ms |
| Geser satu kartu | 60 | 16,8 ms | 17,6 ms |
| Geser semua kartu sekaligus | 60 | 17,6 ms | 17,8 ms |

Board tampil sekitar 0,14 detik setelah dibuka, dan isi catatannya menyusul di sekitar 0,2 detik.

Cara ukur: event `wheel` dan `pointermove` buatan, satu per frame, dengan jarak antar-`requestAnimationFrame` sebagai lama frame. Angka 60 fps adalah batas layar ini, jadi ruang sisa di atasnya tidak terukur. Belum diuji di mesin lain atau di layar 120 Hz.

## Yang pernah lambat

Menggeser atau zoom dengan semua kartu terpilih hanya 35–37 fps. Penyebabnya `overflow-y: auto` di setiap kartu terpilih, yang membuat ratusan area scroll. Sekarang isi kartu hanya bisa di-scroll jika tepat satu kartu yang terpilih. CSS containment dan `content-visibility` juga dicoba, tetapi tidak mengubah angka, jadi tidak dipakai.
