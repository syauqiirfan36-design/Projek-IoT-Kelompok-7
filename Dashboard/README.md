# Dashboard Monitoring - IoT Kelompok 7 (BOM 7: AI Cardiovascular & Hypoxia Analyzer)

Dashboard ini dirancang khusus untuk memonitor, mendemonstrasikan, dan mereferensikan proyek IoT **BOM 7: AI Cardiovascular Stress & Hypoxia Analyzer** dari file `IoT Kelompok 7.md`.

Fokus utama dashboard ini adalah **kejelasan informasi, kemudahan pemantauan telemetri, dan zero-friction** (dapat langsung dibuka di browser tanpa perlu install server Node.js atau dependency tambahan).

---

## 🚀 Cara Membuka Dashboard

1. **Buka Langsung di Browser**:
   - Buka file [`index.html`](./index.html) di Google Chrome atau Microsoft Edge.
2. **Berjalan Secara Lokal**:
   - Grafik Canvas dan logika dashboard berjalan tanpa server atau dependency tambahan. Google Fonts hanya dimuat jika koneksi internet tersedia; font sistem digunakan sebagai fallback.

## Struktur Berkas

- [`index.html`](./index.html): struktur halaman dan konten dashboard.
- [`style.css`](./style.css): stylesheet yang digunakan dashboard.
- [`app.js`](./app.js): interaksi, simulasi, serial USB, dan utilitas dashboard.
- [`BOM7_ESP32C3.ino`](./firmware/BOM7_ESP32C3/BOM7_ESP32C3.ino): firmware ESP32-C3 untuk sensor, status perangkat, perintah serial, Groq, dan Telegram.

## Menyambungkan ESP32-C3

1. Pasang library **SparkFun MAX3010x** dan **ArduinoJson 7** di Arduino IDE, lalu buka `firmware/BOM7_ESP32C3/BOM7_ESP32C3.ino` dengan board **ESP32C3 Dev Module**.
2. Jika `secrets.h` belum ada, salin `secrets.example.h` menjadi `secrets.h` di folder sketch; jangan menimpa file lokal yang sudah terisi. Isi kredensial hanya di `secrets.h`, dan jangan bagikan atau commit file tersebut.
3. Upload sketch dan pastikan Serial Monitor menggunakan **115200 baud**. Tutup Serial Monitor sebelum dashboard membuka port yang sama.
4. Buka dashboard di Chrome atau Edge dalam konteks aman, pilih **Hubungkan USB Serial**, lalu izinkan akses ke port ESP32. Dashboard membaca dan mengirim data langsung melalui USB; tidak ada backend.
5. Firmware mengirim event JSON satu baris untuk status, sampel PPG, pengukuran, analisis, hasil Telegram, diagnostik, dan ACK perintah. Selama akuisisi, event `ppg` membawa nilai IR AC aktual pada sekitar 25 sampel/detik; data ini divisualisasikan di canvas dan tidak dibuat dari BPM. Pengiriman Groq/Telegram ditangani ESP32; dashboard tidak menerima atau menyimpan kredensial layanan.

Perintah yang diterima firmware (satu per baris):

- `STATUS`: minta fase, status sensor, dan status Wi-Fi.
- `CALIB_TEST`: periksa apakah sampel IR/RED terbaru tersedia dan apakah jari terdeteksi; perintah ini **bukan** kalibrasi medis dan tidak mengubah akuisisi.
- `BEEP_TEST`: bunyikan buzzer sekali; ditolak saat stabilisasi, akuisisi, atau kalkulasi. Dashboard menonaktifkan perintah selama proses kalkulasi/pengiriman yang bersifat blocking.

Firmware membalas perintah dengan event `command_ack`; perintah lain ditolak. Tombol preset, siklus 40 detik, dan pratinjau laporan adalah simulasi lokal dan tidak menghasilkan gelombang PPG. Tombol **Uji Buzzer ESP32** mengirim `BEEP_TEST`; tombol simulasi nada hanya memutar audio browser. Laporan Groq memakai ambang edukatif, menyatakan keterbatasan pengukuran 30 detik, dan bukan diagnosis medis; nilai SpO2 adalah estimasi optik yang belum tervalidasi. Komunikasi perangkat, sensor, Wi-Fi, Groq, dan Telegram tetap perlu diuji pada perangkat fisik setelah kredensial lokal diisi.

---

## 📊 Fitur-Fitur Utama Dashboard

### 1. Panel Status Mesin Keadaan (State Machine)
- Menampilkan indikator tahapan pengukuran secara visual:
  - **Fase 1**: Idle (Tunggu Jari ditempelkan di velcro).
  - **Fase 2**: Stabilisasi 5 detik (Kalibrasi DC offset sinyal PPG).
  - **Fase 3**: Akuisisi 30 detik (Pengambilan 100 Hz & filter IBI).
  - **Fase 4**: Kalkulasi Metrik & Kirim ke Groq LLM.
  - **Fase 5**: Menunggu jari dilepas; status pengiriman Telegram mengikuti ACK perangkat (bisa berhasil atau gagal).

### 2. 4 Kartu Metrik Vital & Indikator Ambang Batas
- **Heart Rate (BPM)**: Menampilkan frekuensi denyut jantung dan kategori (*Normal: 60–90, Waspada: 91–105, Takikardia: >105*).
- **SpO2 (Saturasi Oksigen)**: Evaluasi risiko hipoksia (*Normal: 96–100%, Waspada: 93–95%, Bahaya: <93%*).
- **HRV RMSSD (Stres Saraf)**: Refleksi sistem saraf parasimpatis (*Normal/Rileks: ≥40 ms, Stres Sedang: 25–39 ms, Stres Tinggi: <25 ms*).
- **SDNN & Rasio SDNN/RMSSD**: Variabilitas denyut total dan keseimbangan simpatis/parasimpatis.

### 3. Koneksi Langsung ke ESP32 via USB (Web Serial API)
- Tombol **"Hubungkan Serial USB"**:
  - Menggunakan Web Serial API bawaan Chrome/Edge untuk membaca dan mengirim data pada 115200 baud tanpa backend.
  - Event JSON dari ESP32 memperbarui metrik, fase pengukuran, status sensor/Wi-Fi, hasil analisis, dan status pengiriman Telegram.
  - TX hanya mengizinkan `STATUS`, `CALIB_TEST`, dan `BEEP_TEST`; status sukses tidak ditampilkan sebelum menerima ACK dari perangkat.

### 4. Preset Skenario Uji Cepat (Ideal untuk Demo/Sidang)
- Tersedia tombol cepat untuk mensimulasikan kondisi tanpa harus mencolok alat:
  - **🟢 Normal** (BPM 76.4, SpO2 98.2%, RMSSD 48.5 ms)
  - **🟡 Stres Tinggi** (BPM 88.0, SpO2 97.5%, RMSSD 18.2 ms)
  - **🔴 Hipoksia / Oksigen Rendah** (BPM 96.0, SpO2 89.4%, RMSSD 22.0 ms)
  - **🟠 Takikardia / Detak Cepat** (BPM 112.5, SpO2 96.8%, RMSSD 14.5 ms)

### 5. Visualisasi Gelombang
- Canvas menerima sinyal IR AC PPG langsung dari ESP32 selama fase akuisisi. Sampel diturunkan dari 100 Hz menjadi sekitar 25 Hz untuk menjaga kelancaran USB Serial.
- Preset dan simulasi tidak membuat bentuk gelombang sensor; panel menampilkan status menunggu PPG.

### 6. Tab Referensi Cepat Proyek
- **Peta Pin & Wiring Breadboard**: Pinout lengkap ESP32-C3 SuperMini, MAX30102, Transistor 2N3904, Buzzer, dan LED.
- **Matriks Ambang Batas Medis**: Tabel komprehensif acuan nilai normal, waspada, dan bahaya.
- **Arti Nada Buzzer**: Tabel panduan arti bip 1×, bip 2×, bip panjang, dan bip 3× berulang.
- **Troubleshooting Cepat**: Panduan solusi jika port tidak muncul, I2C 0x57 error, Wi-Fi gagal, atau Groq/Telegram error.
- **Console Log Serial ESP32**: Monitor log serial waktu-nyata dengan fitur auto-scroll dan pembersihan log.

### Riwayat Pengukuran

- Hasil dari ESP32 dan data contoh dicatat terpisah; data contoh diberi label **Data contoh**.
- Riwayat disimpan di `localStorage` browser yang sedang digunakan, maksimal 50 sesi. Riwayat tidak dikirim ke server.
- Buka tab **Laporan** untuk melihat waktu dan metrik, mengunduh semua sesi sebagai CSV, atau menghapus riwayat. Menghapus data dashboard saat ini tidak menghapus riwayat.
- Penyimpanan terikat pada profil browser dan alamat asal halaman. Jika browser memblokir penyimpanan lokal atau data tersimpan rusak, dashboard menampilkan pesan; data yang tak terbaca tidak ditimpa otomatis.
