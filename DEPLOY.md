# Hướng dẫn Deploy & Phát hành GeoSketch AI — NTQ TECH

## 1. Deploy Server Bản quyền & AI Proxy (`NTQ TECH`)
Server nằm tại `server/index.mjs` (không phụ thuộc package ngoài, chạy trực tiếp bằng Node.js).

### Cách A: Deploy lên Render (nhanh nhất)
1. Đưa repo `D:\Projects\geo-sketch-ai` lên GitHub.
2. Vào Render -> **New Blueprint** -> chọn repo (tự đọc file `render.yaml`).
3. Thêm biến môi trường `GEMINI_API_KEY` trong Dashboard của Render.
4. Sau khi deploy, lấy URL (ví dụ `https://ntqtech-geosketch.onrender.com`).

### Cách B: Deploy lên VPS bằng Docker
```bash
docker build -t ntqtech-geosketch-server .
docker run -d -p 8787:8787 -e GEMINI_API_KEY="YOUR_KEY" --name ntq-server ntqtech-geosketch-server
```

---

## 2. Deploy Bản Web lên Internet (Vercel / Cloudflare Pages)
1. Trên **Vercel**, import repo GitHub (tự nhận diện `vercel.json`).
2. Thêm biến môi trường:
   - `VITE_PROXY_URL` = URL server ở Bước 1 (ví dụ `https://ntqtech-geosketch.onrender.com`).
3. Bấm **Deploy**. Học sinh & giáo viên truy cập trực tiếp bằng link web HTTPS.

---

## 3. Tự động xuất bộ cài đặt Windows (`.exe`) & macOS (`.dmg`)
- File workflow nằm tại `.github/workflows/build-release.yml`.
- Khi đẩy code lên nhánh `main` (hoặc tạo tag `v1.0.0`), GitHub Actions sẽ tự động chạy `npm test`, `npm run build` và xuất ra:
  - Bộ cài **Windows**: `GeoSketch AI-Setup-*.exe`
  - Bộ cài **macOS**: `GeoSketch AI-*.dmg` (hỗ trợ cả chip Intel x64 và Apple Silicon arm64).
- Trên máy Windows cục bộ, có thể chạy trực tiếp:
  ```powershell
  npm run dist:win
  ```
