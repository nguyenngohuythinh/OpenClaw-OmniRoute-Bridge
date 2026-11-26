# Hướng dẫn sử dụng — OpenClaw-OmniRoute-Bridge V3.0

## 1. Tổng quan 9 khu vực điều hướng
1. **Overview:** Theo dõi sức khỏe thời gian thực của 6 thành phần (Bridge, OpenClaw CLI, OpenClaw Gateway, OmniRoute, API Connection, Active Model) với trạng thái rõ ràng (`Online`, `Offline`, `Error`, `Unknown`, `Not Installed`).
2. **Connections:** Nhập Base URL, bấm **Lấy API Key** (mở `http://localhost:20128/dashboard/api-manager` trong tab mới), dán/hiện/ẩn API Key, kiểm tra kết nối và áp dụng nhanh model cho OpenClaw.
3. **OpenClaw Control Center:** Điều khiển Start / Stop / Restart / Refresh Gateway, xem PID, Port, CLI Version, Uptime, đường dẫn file cấu hình và khôi phục bản sao lưu `.bak`.
4. **OmniRoute Models:** Bộ chọn 4 nhóm (Automatic Routing với `auto:free`, Free Models đã xác minh, All Models có tìm kiếm & lọc, Custom Model có kiểm tra), Refresh Models giữ nguyên lựa chọn, Test Model có bảo vệ chi phí và bảng trạng thái Provider (không spam inference).
5. **AI Chat:** Tạo nhiều hội thoại, đổi tên, xóa, chọn model, stream phản hồi theo thời gian thực, dừng phản hồi, tạo lại phản hồi cuối, sao chép mã nguồn trong code block và xuất hội thoại sang `.md` hoặc `.json`.
6. **Agent Workspace:** Liệt kê agent thực tế từ OpenClaw CLI, xem automations/cron, tạo và chạy tác vụ agent có hộp thoại xác nhận quyền khi phát hiện hành động rủi ro, dừng tác vụ đang chạy và xem lịch sử/log/kết quả.
7. **Usage & Cost:** Theo dõi tổng request, thành công/thất bại, input/output/total tokens, chi phí ước tính và quota miễn phí (hiển thị `Not Available` nếu API không trả về).
8. **Logs:** Xem Live Runtime Logs (1–500 dòng), bật Auto-refresh và Auto-scroll. Mọi thông tin nhạy cảm đều được che trước khi hiển thị.
9. **Settings:** Chuyển Dark/Light/System Theme, bật/tắt Strict Free Mode, bật/tắt xác nhận hành động nhạy cảm của Agent, đổi Base URL mặc định và xóa dữ liệu cục bộ.

## 2. Quy tắc Strict Free Mode
- Mặc định **bật** để bảo vệ người dùng khỏi chi phí ngoài ý muốn.
- Chỉ các model hoặc combo có metadata giá bằng `0` / `free` / `free_tier` từ OmniRoute mới được xếp vào nhóm miễn phí.
- Model có chữ `:free` trong tên nhưng **không có metadata giá** vẫn được xếp vào `Unverified Price` và bị chặn mặc định cho đến khi bạn xác nhận thủ công.
- Khi model miễn phí gặp lỗi `429` (hết quota), Bridge báo lỗi `QUOTA_EXHAUSTED` và **không** tự động fallback sang model trả phí.
