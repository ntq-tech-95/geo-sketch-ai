# Hướng dẫn Deploy GeoSketch AI Proxy lên Cloudflare Workers (Miễn phí 100k lượt/ngày)

Thư mục `cloudflare-worker/` không dùng bất kỳ thư viện ngoài nào, chạy trực tiếp trên mạng biên Cloudflare (**100.000 request/ngày miễn phí**, không giới hạn 750 giờ, không ngủ đông, không cần UptimeRobot) và dùng chung dữ liệu **Upstash Redis** cũ (giữ nguyên 100% mã bản quyền & kho mẫu đã lưu).

---

## Cách deploy nhanh nhất qua giao diện Web Cloudflare (từ GitHub, 2 phút)

1. Đăng nhập https://dash.cloudflare.com (miễn phí, không cần thẻ tín dụng).
2. Menu trái chọn **Compute (Workers) → Workers & Pages** → bấm **Create** → chọn **Import a repository** (kết nối GitHub).
3. Chọn repo **`ntq-tech-95/geo-sketch-ai`**, cấu hình đúng 2 mục:
   - **Project name:** `geosketch-ai-proxy`
   - **Root directory (Path):** `cloudflare-worker`
   - **Build command:** *(để trống)*
   - **Deploy command:** `npx wrangler deploy`
4. Bấm **Save and Deploy** (lần đầu deploy xong sẽ có link dạng `https://geosketch-ai-proxy.<ten-tai-khoan>.workers.dev`).
5. Vào Worker vừa tạo → tab **Settings → Variables and Secrets** → bấm **Add** để thêm 5 biến (giống hệt bên Render cũ):
   - `UPSTASH_REDIS_REST_URL` *(chọn Secret hoặc Text)*
   - `UPSTASH_REDIS_REST_TOKEN` *(Secret)*
   - `GEMINI_API_KEYS` *(Secret — nhiều key cách nhau bằng dấu phẩy)*
   - `GROQ_API_KEY` *(Secret)*
   - `ADMIN_TOKEN` *(Secret — mật khẩu vào trang `/admin`)*
   - *(Tùy chọn)* `LICENSE_SECRET` *(Secret — nên điền giống bên Render để các máy đã kích hoạt giữ nguyên phiên)*
6. Bấm **Deploy** để áp dụng biến môi trường.

---

## Kiểm tra ngay sau khi deploy
- Mở `https://<worker-url>/api/health` → thấy `"ok": true`, `"runtime": "cloudflare-workers"`, `"licenseStorage": "upstash-redis"`.
- Mở `https://<worker-url>/admin` → nhập `ADMIN_TOKEN` để xem lại toàn bộ mã bản quyền cũ từ Upstash Redis.
