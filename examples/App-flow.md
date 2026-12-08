# NGUYENBANG — tích hợp giao diện App
Chỉ dùng với ứng dụng bạn có quyền chỉnh sửa. Chưa có mã nguồn App hay nền tảng cụ thể nên không có bản IPA/APK/EXE đã tích hợp.

- Màn hình nhập key: tiêu đề NGUYENBANG, ô nhập key, nút Xác nhận, Paste, Get key free. Nút Paste đọc clipboard bằng API nền tảng. Get key free mở URL Worker hoặc GitHub Pages.
- Tạo UUID ngẫu nhiên một lần, lưu trong kho lưu trữ riêng của App (Keychain/Keystore hoặc AppData). Gửi làm device_id; không cần UDID thật. Đây không phải mã phần cứng chống giả mạo.
- Bắt đầu bộ đếm 60 giây bằng đồng hồ monotonic của nền tảng. Key sai không reset bộ đếm. Khi xác thực thành công, dừng bộ đếm, mở phần chức năng và lưu key trong kho riêng. Nếu quá 60 giây, đóng ứng dụng trên nền tảng cho phép. iOS không khuyến khích tự kết thúc ứng dụng; cần lựa chọn hành vi phù hợp nền tảng và phân phối.
- Kiểm tra lại key đã lưu khi mở App, khi trở lại foreground và định kỳ (ví dụ 60 giây); khóa chức năng ngay khi đến expires_at. Không dùng giờ máy khách làm nguồn xác thực duy nhất.
- Khi server báo expired: hiện Key đã hết hạn, key cũ, Đổi key, Copy Key; không cần UDID. Đếm 60 giây rồi đóng App. Đổi key mở lại màn hình nhập; không tự gia hạn key cũ.
- SERVER_UNAVAILABLE là lỗi kết nối, không phải key sai; cho thử lại trong thời gian còn lại. Không mở khóa khi chưa có xác thực hợp lệ.
- Mã C# KeyClient.cs dành cho .NET 8 hoặc tương thích. Chưa biên dịch/kiểm thử trên App thật. Không nhúng ADMIN_TOKEN hoặc token vượt link vào App.
