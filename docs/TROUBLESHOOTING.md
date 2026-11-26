# Hướng dẫn xử lý sự cố (Troubleshooting Guide)

## 1. PowerShell báo lỗi `running scripts is disabled on this system` (`npm.ps1` / `openclaw.ps1`)
- **Nguyên nhân:** Windows PowerShell Execution Policy chặn chạy file `.ps1`.
- **Cách khắc phục:** Dùng `npm.cmd` và `openclaw.cmd` thay cho `npm` / `openclaw`. Không cần hạ chính sách bảo mật Windows.

## 2. OmniRoute báo `401 Unauthorized` hoặc `OMNIROUTE_AUTH_REQUIRED`
- **Nguyên nhân:** OmniRoute đang online nhưng yêu cầu API Key cho `/v1/models`.
- **Cách khắc phục:** Bấm nút **Lấy API Key** trong mục **Connections** (mở `http://localhost:20128/dashboard/api-manager`), sao chép OmniRoute API Key và dán vào ô API Key. Không nhập OpenClaw Gateway token vào ô này.

## 3. Chế độ `auto:free` báo `AUTO_FREE_UNAVAILABLE`
- **Nguyên nhân:** Danh mục `GET /v1/models` của OmniRoute hiện không chứa native alias `auto:free` đã xác minh, combo miễn phí hay model nào có metadata giá `0` / `free` / `free_tier`.
- **Cách khắc phục:**
  1. Mở OmniRoute Dashboard và kiểm tra cấu hình provider/combo miễn phí.
  2. Bấm **Refresh Models** trên Bridge.
  3. Nếu muốn sử dụng một model chưa có metadata giá, bạn có thể chọn model đó và xác nhận thủ công trong hộp thoại cảnh báo chi phí.

## 4. OpenClaw báo `CONFIG_MISSING`, `CONFIG_INVALID` hoặc `OPENCLAW_SERVICE_NOT_INSTALLED`
- **Khắc phục:**
  - Chưa có cấu hình: chạy `openclaw.cmd onboard`
  - Cấu hình lỗi schema (ví dụ thiếu `agents.entries`): chạy `openclaw.cmd config validate` hoặc `openclaw.cmd doctor --fix`
  - Chưa cài Windows Scheduled Task service: chạy `openclaw.cmd gateway install`

## 5. Lỗi `OPENCLAW_BUSY` hoặc `PORT_IN_USE`
- **`OPENCLAW_BUSY`:** Đang có một thao tác Start/Stop/Restart/Configure khác chưa xong (có thể từ tab khác). Đợi tối đa 90 giây rồi bấm **Làm mới**.
- **`PORT_IN_USE`:** Cổng Gateway (mặc định `18789`) đang bị tiến trình khác chiếm. Kiểm tra bằng `netstat -ano | findstr :18789` trước khi khởi động lại.

## 6. Lỗi `QUOTA_EXHAUSTED` (HTTP 429) khi trò chuyện
- **Nguyên nhân:** Model miễn phí hoặc free tier đã hết hạn mức tạm thời.
- **Cách khắc phục:** Bridge không tự chuyển sang model trả phí. Hãy đợi quota hồi phục hoặc chọn model miễn phí khác trong mục **OmniRoute Models**.

## 7. Cổng Bridge `3000` đã bị chiếm (`EADDRINUSE`)
- Đặt biến môi trường `PORT` sang cổng khác trước khi chạy:
  ```powershell
  $env:PORT = "3001"
  npm.cmd start
  ```
