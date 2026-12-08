# AUTO KEY SERVER — Hướng dẫn

## 1. Cài đặt
Cài Node.js LTS từ https://nodejs.org/ và tạo tài khoản https://dash.cloudflare.com/ . Giải nén ZIP, mở PowerShell trong thư mục chứa wrangler.toml.

```powershell
npx wrangler login
npx wrangler d1 create auto-key-db
```
Sao chép database_id do lệnh trả về, thay THAY_DATABASE_ID trong wrangler.toml (nếu Wrangler tự thêm cấu hình, giữ duy nhất một binding DB).

```powershell
npx wrangler d1 execute auto-key-db --remote --file=./schema.sql
npx wrangler deploy
npx wrangler secret put ADMIN_TOKEN
```
Khi được hỏi token, nhập chuỗi bí mật ngẫu nhiên dài ít nhất 32 ký tự. Lưu riêng. Mở URL workers.dev được in ra, thêm /api/health để kiểm tra. /admin.html là trang quản trị.

## 2. Thử nghiệm riêng
Chỉ trên deployment thử nghiệm, sửa DEMO_MODE thành "true" và deploy lại. Mở trang chủ, GET KEY, bấm Hoàn thành mô phỏng. Key có thể được xác thực qua API; tải lại trang chỉ hiện key cũ. Sau khi thử, xóa database thử nghiệm hoặc dùng database mới cho production (key demo vẫn tồn tại nếu dùng chung DB). Chuyển DEMO_MODE về "false" và deploy. Không bật demo trên hệ thống thật.

## 3. Kết nối dịch vụ vượt link thật
Chưa có tài liệu 3 nhà cung cấp nên mã chỉ có hợp đồng adapter, không phải API GTraffic hay API của nhà cung cấp cụ thể. Mỗi adapter HTTPS do bạn kiểm soát phải nhận POST JSON {session_id,return_url,callback_url}, Authorization: Bearer TOKEN, tạo link theo tài liệu nhà cung cấp rồi trả {"url":"https://..."}. Adapter phải xác minh hoàn thành bằng callback có chữ ký hoặc API kiểm tra chính thức của nhà cung cấp, rồi POST callback_url với Authorization: Bearer CALLBACK_SECRET và JSON {"session_id":"...","verified":true}. Không dùng redirect hoặc tham số URL làm bằng chứng. Nếu nhà cung cấp không có xác minh đáng tin cậy thì không tích hợp theo cách này.

Cài bí mật cho từng adapter (thay 1 bằng 2, 3):
```powershell
npx wrangler secret put PROVIDER_1_URL
npx wrangler secret put PROVIDER_1_TOKEN
npx wrangler secret put CALLBACK_1_SECRET
```
Adapter phải dùng đúng CALLBACK_1_SECRET ở phía server; không đưa token vào HTML/App. Server random trong các adapter đã cấu hình, thử adapter khác khi lỗi. Nếu tạo link bị timeout, nhà cung cấp có thể đã tạo link; hệ thống không đảm bảo tránh tạo link dư phía nhà cung cấp.

## 4. Gắn vào web
```html
<a href="https://THAY-TEN.workers.dev/" target="_blank" rel="noopener">GET KEY</a>
```
Dùng URL thật. Không cần thay đổi backend website hiện tại. Người dùng cần giữ cookie trình duyệt ban đầu để xem lại key. Không nhúng iframe vì cookie bên thứ ba có thể bị chặn.

## 5. Gắn vào app C# .NET 8
Chép examples/KeyClient.cs vào project, sửa BaseUrl. Nút Get Key mở URL bằng Process.Start với UseShellExecute=true. Nút đăng nhập gọi await KeyClient.VerifyAsync(txtKey.Text, deviceId). deviceId phải ổn định qua các lần mở app (ví dụ GUID lưu trong LocalApplicationData; có thể bị sao chép hoặc thay đổi, không phải HWID chống giả mạo tuyệt đối). Nếu trả true thì mở form chính, false thì báo key sai/hết hạn. Bắt HttpRequestException và TaskCanceledException để báo lỗi kết nối, không coi là key sai. Kiểm tra lại khi mở app và định kỳ nếu cần thu hồi key. Không đặt ADMIN_TOKEN trong app. Xác thực trên app có thể bị sửa nếu người dùng chỉnh binary; chức năng giá trị cao nên kiểm tra ở backend.

## 6. API
POST /api/verify JSON {"key":"KEY-...","device_id":"device-01"}; trả {"ok":true,"expires_at":...} hoặc {"ok":false,"error":"..."}. Lần xác thực hợp lệ đầu tiên kích hoạt key. GET /api/health kiểm tra DB. Admin có thể xem 200 phiên gần nhất và thu hồi.

Mặc định key dùng 24 giờ sau kích hoạt vì chưa có yêu cầu khác. LICENSE_HOURS trong wrangler.toml có thể chỉnh (ảnh hưởng cả key đã kích hoạt). Link 30 phút, key chưa kích hoạt 15 phút; hết hạn được kiểm tra theo thời gian server, không cần tác vụ nền. Không giới hạn lượt theo ngày. Không xóa key cũ để còn hiển thị. Chưa có chống spam/rate limit riêng trong code; trước khi public cần cấu hình Cloudflare WAF/rate limiting hoặc Turnstile, giám sát quota, backup D1, kiểm thử tải và callback thật. Mã chưa được deploy hoặc kiểm thử tích hợp Cloudflare. Key lưu trong DB dạng đọc được để hiển thị lại; giới hạn quyền DB và quản trị.

Tài liệu: https://developers.cloudflare.com/d1/get-started/ ; https://developers.cloudflare.com/workers/wrangler/configuration/

## Bản NGUYENBANG
Định dạng NB- + 10 ký tự [0-9a-zA-Z], ngẫu nhiên bằng Web Crypto, UNIQUE phân biệt hoa thường. Khi va chạm thử lại; nếu toàn bộ không gian độ dài đã dùng hết thì tăng độ dài (kiểm tra bằng BigInt). Giới hạn 32 lần thử mỗi callback để tránh treo Worker; nếu quá giới hạn trả lỗi và callback tin cậy có thể thử lại trước khi hết 30 phút. Không xóa lịch sử key. Không thể kiểm thử tình huống thực tế dùng hết 62^10 tổ hợp trên D1. Demo key bị từ chối khi demo tắt. API verify trả server_time và expires_at tính bằng mili giây Unix. Xem HUONG-DAN-GITHUB.md và examples/App-flow.md cho hướng dẫn hiện tại.
