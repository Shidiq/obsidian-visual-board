# Uji manual

Pasang build terbaru ke vault uji dengan `npm run install-test`, lalu matikan dan aktifkan lagi plugin **Visual Board** di Settings → Community plugins.

## Fase 2: view dasar

1. Klik kanan `Boards/Main` di file explorer, pilih **Open as Visual Board**. Enam kartu dan satu garis tampil.
2. Scroll untuk menggeser, cubit trackpad atau Cmd+scroll untuk zoom. Titik di bawah kursor tidak bergeser.
3. Seret kartu "Main board". Garisnya ikut, dan kartu tetap di posisi baru setelah tab ditutup lalu dibuka lagi.
4. Seret di area kosong untuk memilih beberapa kartu, lalu geser semuanya sekaligus.
5. Pilih satu kartu, ubah ukurannya dari sudut dan dari sisi.
6. Tekan Backspace, lalu Cmd+Z. Kartu kembali. Berkas catatannya tidak pernah terhapus.
7. Klik biasa `Boards/Main` di file explorer. Board terbuka di Canvas bawaan dengan posisi yang sama.
8. Buka kembali di Visual Board, jalankan command **Restore a snapshot**, pilih yang terbaru, lalu Cmd+Z.
9. Ganti tema terang/gelap. Kartu, garis, dan tombol tetap terbaca.

## Fase 3: isi kartu

1. Buka `Boards/Main`, centang "First task". Centangnya tetap ada setelah tab dibuka ulang.
2. Klik dua kali kartu "Main board", ubah teksnya, lalu klik di luar kartu. Klik dua kali di area kosong untuk membuat kartu baru.
3. Klik tombol **Add checklist** di bawah, ketik beberapa baris dengan Enter, lalu Escape.
4. Salin sebuah alamat web dari browser, klik board, lalu Cmd+V. Klik alamat di kartunya: browser terbuka.
5. Seret `Assets/sample` dan sebuah catatan dari file explorer ke board.
6. Klik **Add column**, beri judul, lalu Enter. Seret tiga kartu ke dalamnya, ubah urutannya, lalu keluarkan satu.
7. Pilih satu kartu, tarik salah satu titik ungu di sisinya ke kartu lain. Klik dua kali garisnya untuk memberi label; klik lalu Backspace untuk menghapusnya.
8. Klik **Add note**, beri nama, lalu Enter. Klik dua kali kartunya untuk membuka catatan.
9. Klik biasa `Boards/Main` di file explorer. Semua kartu, Column, dan garis tampil di Canvas bawaan.

## Fase 4: navigasi dan Unsorted

1. Buka `Boards/Main`, klik dua kali kartu "Cycle A", lalu kartu "Cycle B" di dalamnya. Jejak `Main > Cycle A > Cycle B` tampil di kiri atas.
2. Klik dua kali kartu "Cycle A" di dalam Cycle B. Jejaknya kembali ke `Main > Cycle A`, tidak bertambah panjang.
3. Klik `Main` di jejak untuk kembali.
4. Tekan Cmd+F, ketik `rename test`, lalu Enter. Kamera berpindah ke kartu "Rename Me".
5. Klik **Add board**, beri nama, lalu klik dua kali kartunya.
6. Seret `Clipping` dari panel Unsorted ke board. Berkasnya pindah ke folder `Boards`.
7. Tekan Cmd+Z. Kartunya hilang dan berkasnya kembali ke `Unsorted`.
8. Sembunyikan panel dengan tombol di kepala panel, buka board lain, lalu tampilkan lagi.
9. Buka Settings → Visual Board dan ganti folder Unsorted. Panel langsung mengikuti.

## Fase 5: keyboard dan instalasi

1. Buka `Boards/Main`, tekan Enter, lalu Tab beberapa kali. Pilihan berpindah antar-kartu dan kamera mengikuti.
2. Tekan tombol panah, lalu Shift+panah. Kartu bergeser.
3. Tekan Enter di kartu teks, ketik, lalu Escape. Tekan Enter di kartu board: board-nya terbuka.
4. Pilih kartu di dalam Column, tekan panah bawah. Urutannya bertukar.
5. Tekan Escape, lalu Tab. Fokus pindah ke tombol di kanan atas.
6. Pilih satu catatan panjang, lalu scroll di atasnya. Yang bergerak isi kartunya, bukan board.
7. Ikuti bagian "Instalasi manual" di README untuk vault uji lain.

## Mode baca di mobile

Lakukan di ponsel atau tablet asli dengan vault uji. Emulasi desktop tidak menguji performa dan gesture sistem.

1. Buka `Boards/Main` lewat menu berkas → **Open as Visual Board**. Tombol tambah kartu, undo, dan panel Unsorted tidak ada.
2. Geser dengan satu jari, mulai dari area kosong, dari atas kartu, dan dari tepi layar. Board bergeser, kartu tidak pindah, sidebar tidak terbuka.
3. Cubit dengan dua jari. Titik di antara jari tidak bergeser.
4. Ketuk checkbox "First task". Centangnya tidak berubah.
5. Ketuk kartu "Cycle A", lalu `Main` di jejak untuk kembali. Ketuk kartu "Idea": catatannya terbuka.
6. Buat kartu teks panjang di desktop. Di ponsel, ketuk kartunya, lalu geser isinya.
7. Ketuk tombol pensil, geser satu kartu di Canvas bawaan, lalu tekan tombol kembali. Posisi barunya tampil.
8. Buka board terbesar Anda di salinan vault. Geser dan zoom tetap lancar.
