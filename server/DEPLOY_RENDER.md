# Hướng dẫn Deploy GeoSketch AI Proxy Server lên Render.com (NTQ TECH)

Server Proxy nằm trong thư mục `server/` sử dụng **100% Node.js chuẩn (không cần cài thêm package)** nên deploy lên Render.com chỉ mất ~10 giây.

---

## Bước 1: Đẩy mã nguồn lên GitHub
Tại `D:\Projects\geo-sketch-ai`, tạo một repo mới (có thể để **Private**) trên GitHub rồi chạy:
```powershell
git remote add origin https://github.com/<ten-tai-khoan>/<ten-repo>.git
git push -u origin main
```

---

## Bước 2: Tạo dịch vụ trên Render.com (Bằng Blueprint có sẵn)
1. Đăng nhập https://dashboard.render.com (bằng tài khoản GitHub).
2. Bấm **New +** → chọn **Blueprint**.
3. Chọn repo vừa push — Render sẽ tự đọc file `render.yaml` ở thư mục gốc (`region: singapore`, `startCommand: node server/index.mjs`, `healthCheckPath: /api/health`).
4. Điền các biến môi trường khi Render hỏi:
   - `GEMINI_API_KEYS`: dán 1 hoặc nhiều Gemini key, cách nhau bằng dấu phẩy (vd: `AIzaKey1,AIzaKey2`).
   - `GROQ_API_KEY`: dán Groq key (`gsk_...`, lấy miễn phí tại https://console.groq.com/keys) để dự phòng tự động khi Gemini hết hạn mức.
   - `ADMIN_TOKEN` và `LICENSE_SECRET`: Render sẽ tự sinh ngẫu nhiên (bạn vào tab **Environment** để xem lại `ADMIN_TOKEN` khi cần tạo mã bản quyền).
5. Bấm **Apply** → đợi ~15 giây để dịch vụ chuyển sang trạng thái **Live**.

---

## Bước 3: Kiểm tra server đã chạy ổn
Mở trình duyệt vào đường dẫn (thay bằng URL Render cấp cho bạn):
```text
https://geosketch-ai-proxy.onrender.com/api/health
```
Kết quả mẫu thành công:
```json
{
  "ok": true,
  "vendor": "NTQ TECH",
  "service": "GeoSketch AI License & AI Proxy",
  "aiProxyConfigured": true,
  "geminiKeyCount": 2,
  "groqFallbackConfigured": true,
  "groqKeyCount": 1
}
```

---

## Bước 4: Tạo & quản lý mã bản quyền từ xa (không cần SSH)
Mở PowerShell trên máy bạn, thay `SERVER_URL` và `ADMIN_TOKEN` (lấy trong tab Environment của Render):

### Tạo mã bản quyền mới cho giáo viên/học sinh:
```powershell
$headers = @{ Authorization = "Bearer <ADMIN_TOKEN_CUA_BAN>" }
$body = @{
  licensee   = "Thầy Nguyễn Văn A"
  expiresAt  = "2027-12-31"
  maxDevices = 3
  tier       = "PRO"
} | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri "https://geosketch-ai-proxy.onrender.com/api/admin/licenses" -Headers $headers -ContentType "application/json" -Body $body
```

### Xem danh sách tất cả mã bản quyền:
```powershell
Invoke-RestMethod -Method Get -Uri "https://geosketch-ai-proxy.onrender.com/api/admin/licenses" -Headers @{ Authorization = "Bearer <ADMIN_TOKEN_CUA_BAN>" }
```

---

## Bước 5: Kết nối App GeoSketch AI với Server Render
1. Mở app **GeoSketch AI** → bấm **Cài đặt / Key**.
2. Ở mục **Bản quyền & Server Proxy (NTQ TECH)**:
   - **URL Server Proxy:** dán `https://geosketch-ai-proxy.onrender.com` (không có dấu `/` ở cuối).
   - **Mã bản quyền:** nhập mã vừa tạo ở Bước 4 (hoặc mã demo `NTQ-DEMO-2026-PRO`).
   - Bấm **Kích hoạt**.
3. Để trống ô API Key cá nhân → mọi yêu cầu AI của người dùng sẽ tự động đi qua Server Proxy (xoay vòng nhiều Gemini key + tự fallback sang Groq).

---

## Lưu ý khi dùng gói Free trên Render
- **Auto-sleep:** Gói Free sẽ tự ngủ sau 15 phút không có truy cập; lần gọi đầu tiên sau khi ngủ mất khoảng 20–30 giây để đánh thức. (Nếu dùng cho lớp học đông người, có thể nâng lên gói Starter \$7/tháng hoặc cài cron ping `/api/health` mỗi 10 phút).
- **Lưu trữ `licenses.json`:** Trên gói Free, filesystem reset khi bạn redeploy. Nếu muốn lưu vĩnh viễn danh sách key & thiết bị qua mỗi lần redeploy, gắn thêm **Render Persistent Disk** tại `/var/data` và đặt biến môi trường `LICENSES_FILE=/var/data/licenses.json`.
