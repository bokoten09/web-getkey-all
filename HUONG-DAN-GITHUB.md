# NGUYENBANG KEY SERVER — triển khai mới
1. Vào https://github.com/new, tạo repo public `nguyenbang-key` (để dùng GitHub Pages Free). Upload nội dung bên trong thư mục này, không upload bí mật. Có thể dùng repo private cho backend riêng nếu muốn.
2. Vào https://dash.cloudflare.com/ → Storage & Databases → D1 → Create database, tên `auto-key-db`. Mở Console và chạy schema.sql. Sao chép Database ID vào wrangler.toml thay THAY_DATABASE_ID.
3. Workers & Pages → Create application → import Git repository → chọn repo. Worker name phải là nguyenbang-key. Nhánh main, thư mục gốc, deploy command `npx wrangler deploy`. Nếu cần cài dependencies, build command `npm install`. Không cần bật máy tính liên tục.
4. Worker Settings → Variables and Secrets: tạo secret ADMIN_TOKEN (chuỗi bí mật ngẫu nhiên dài). Không đăng token lên GitHub.
5. Mở URL Worker + /api/health; phải trả ok:true, demo:false. Chưa cấu hình provider thì GET KEY sẽ báo NO_PROVIDER_CONFIGURED (đúng thiết kế).
6. GitHub Settings → Pages → Deploy from a branch → main → /docs → Save. Sửa docs/config.js thành URL Worker thật (không có dấu / cuối). Sửa GITHUB_ORIGIN trong wrangler.toml thành origin GitHub Pages của bạn, ví dụ https://bokoten09.github.io (không có tên repo).
7. Admin: URL Pages + /admin.html hoặc URL Worker + /admin.html. Nhập ADMIN_TOKEN. Không lưu token trong mã nguồn.
8. Gửi tài liệu API ba dịch vụ vượt link để viết adapter thật. Contract nằm trong README.md. Chưa có callback được xác minh thì không cấp key thật. Không dùng redirect trình duyệt làm bằng chứng vượt link.
9. Gắn Get Key vào web: <a href="https://TEN-WORKER.workers.dev/">GET KEY</a>. App mở cùng URL trong trình duyệt, xác thực bằng POST /api/verify.

## Kiểm thử local (không dùng demo trên server công khai)
Cài Node.js LTS. Mở terminal trong thư mục dự án, chạy `npm install`, `npm test`, `npx wrangler d1 execute auto-key-db --local --file=./schema.sql`, rồi `npx wrangler dev --var DEMO_MODE:true`. Mở URL local mà Wrangler in ra. Nếu cookie Secure không hoạt động trên môi trường local, dùng localhost hoặc HTTPS. Demo chỉ kiểm tra luồng mô phỏng, không có vượt link thật. Không bật demo ở production; key demo không xác thực khi DEMO_MODE=false.

## Lưu ý
Không có giới hạn IP/API theo ngày ở logic nội bộ. Hạ tầng và nhà cung cấp vẫn có hạn mức. Chưa thiết lập chống spam nâng cao, sao lưu tự động hay kiểm thử tải. Dùng database mới, giữ dữ liệu key cũ để tránh tái cấp. Không xóa các bản ghi đã cấp key. D1 dung lượng hữu hạn; không thể lưu vô hạn key thực tế. Thời hạn sau kích hoạt 24 giờ. 60 giây tự đóng thuộc mã App, không thuộc server.
