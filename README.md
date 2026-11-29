# GeoSketch AI — NTQ TECH

Phần mềm vẽ hình học động **2D & 3D** kết hợp **đọc đề toán từ ảnh / file / văn bản** và **dựng hình từng bước có mô phỏng tay cầm thước, compa, ê-ke** phục vụ giảng dạy.

**Tác giả / Bản quyền:** `NTQ TECH` (`© 2026 NTQ TECH`)

---

## Tính năng nổi bật

- **Hình học phẳng 2D (tương tự GeoGebra & Sketchpad)**: Điểm, đoạn thẳng, đường thẳng, tia, đường tròn, đa giác, trung điểm, đường vuông góc (`⊥`), đường song song (`//`), đường trung trực, tia phân giác, tiếp tuyến, giao điểm (`∩`), đo góc (`∠`), bật/tắt số đo độ dài. Kéo điểm tự do để kiểm chứng bất biến hình học theo thời gian thực.
- **Hình học không gian 3D**: Hình chóp (`S.ABCD`, `S.ABC`, chóp đều), lăng trụ (`ABC.A'B'C'`), hình nón, hình trụ, mặt cầu, mặt cắt thiết diện; tự động chuyển cạnh khuất sang nét đứt khi xoay 360°.
- **Nhập đề đa dạng**:
  - Nhập trực tiếp đề tiếng Việt/tiếng Anh (phân tích offline chạy ngay không cần API key).
  - Tải file `.txt`, `.md`, `.docx`, `.pdf`, ảnh (`.png`, `.jpg`, `.webp`) hoặc dán ảnh chụp màn hình (`Ctrl+V`).
  - Tùy chọn nhập **Gemini API Key** để quét ảnh đề và phân tích đề tự do bằng AI.
- **Trình chiếu Dựng hình Từng Bước (Sư phạm)**:
  - Mô phỏng **tay cầm thước thẳng**, **tay xoay compa**, **tay giữ ê-ke vuông góc** và **tay cầm bút** vẽ từng nét theo thứ tự sư phạm.
  - Có thanh tiến trình từng bước, tự động chạy, điều chỉnh tốc độ, nút **Vẽ lại bước**, chế độ **Giảng dạy** toàn màn hình, xuất ảnh PNG có watermark `NTQ TECH` và lưu/mở file `.geosketch`.
- **Bảo mật mã nguồn Production**: Tắt Source Map, làm rối mã (`javascript-obfuscator`), khóa DevTools/inspect trên bản đóng gói Electron ASAR.

---

## Chạy và đóng gói

### 1. Chạy phiên bản Web
```bash
npm install
npm run dev
```
Truy cập `http://localhost:5173`.

### 2. Kiểm thử & Build Production
```bash
npm test
npm run build
```

### 3. Đóng gói bản cài đặt Desktop (Windows & macOS)
```bash
npm install electron electron-builder --save-dev
npm run dist:win   # Xuất GeoSketch AI-Setup.exe (Windows)
npm run dist:mac   # Xuất GeoSketch AI.dmg (macOS)
```
