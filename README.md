# OpenClaw × OmniRoute Bridge V3.0 — AI Personal Control Center

<p align="center">
  <strong>Trung tâm điều khiển AI cá nhân chạy local trên Windows — ưu tiên model miễn phí, minh bạch, bảo mật và dễ sử dụng.</strong>
</p>

<p align="center">
  <a href="https://github.com/nguyenngohuythinh/OpenClaw-OmniRoute-Bridge">Bridge Repository</a> ·
  <a href="https://github.com/nguyenngohuythinh/openclaw">OpenClaw</a> ·
  <a href="https://github.com/nguyenngohuythinh/OmniRoute">OmniRoute</a>
</p>

---

## 1. Dự án dùng để làm gì?

**OpenClaw-OmniRoute-Bridge V3.0 (AI Personal Control Center)** là bảng điều khiển web chạy hoàn toàn trên máy cá nhân (`http://localhost:3000`, chỉ bind `127.0.0.1`), giúp bạn:

- Kết nối **OmniRoute** (`http://localhost:20128/v1`) và lấy API Key trực tiếp từ **OmniRoute API Manager**.
- Khám phá danh sách model từ `GET /v1/models`, lọc model miễn phí đã xác minh metadata và sử dụng chế độ **`auto:free` (Strict Free Mode)** không tự động fallback sang model trả phí.
- Quản lý và điều khiển **OpenClaw Gateway** (Start / Stop / Restart / Refresh, PID, Port, CLI Version, Uptime, Live Logs có redaction, Backup & Rollback cấu hình an toàn).
- Trò chuyện trực tiếp với AI qua **AI Chat Workspace** (SSE streaming, Markdown an toàn chống XSS, lưu lịch sử cục bộ, export JSON/Markdown).
- Quản lý **Agent Workspace** dựa trên OpenClaw CLI thực tế kèm hộp thoại xác nhận quyền trước các hành động nhạy cảm.
- Theo dõi **Usage & Cost** minh bạch (chỉ hiển thị số liệu thực tế; hiển thị `Not Available` nếu API không cung cấp).
- Làm việc thoải mái với giao diện **Dark Mode (mặc định) / Light Mode / System Theme** responsive trên Desktop & Mobile.

> **Lưu ý về chi phí:** OpenClaw, OmniRoute và Bridge là phần mềm tự triển khai chạy local. Một số model qua OmniRoute có thể tính phí hoặc giới hạn quota miễn phí. Bridge bật mặc định **Strict Free Mode** để chặn gọi nhầm model trả phí hoặc chưa xác minh giá.

---

## 2. Cách cài đặt

### Yêu cầu hệ thống
- Windows 10 / 11 (hỗ trợ đầy đủ PowerShell và CMD).
- Node.js 22+ (khuyến nghị Node.js 24).
- npm (`npm.cmd` nếu PowerShell Execution Policy chặn `.ps1`).
- Git, OpenClaw CLI (`openclaw.cmd`) và OmniRoute.

### Cài đặt nhanh
Mở PowerShell hoặc Command Prompt:

```powershell
git clone https://github.com/nguyenngohuythinh/OpenClaw-OmniRoute-Bridge.git
cd OpenClaw-OmniRoute-Bridge
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Sau khi khởi động, truy cập: **http://localhost:3000**

*(Dùng `npm.cmd` giúp chạy ổn định trên Windows mà không cần thay đổi Windows PowerShell Execution Policy. Xem thêm [docs/INSTALLATION.md](docs/INSTALLATION.md).)*

---

## 3. Cách khởi động OmniRoute

1. Khởi động dịch vụ **OmniRoute** trên máy local theo tài liệu dự án [OmniRoute](https://github.com/nguyenngohuythinh/OmniRoute).
2. Địa chỉ mặc định của OmniRoute:
   - Trang quản trị: `http://localhost:20128`
   - API Endpoint: `http://localhost:20128/v1`
   - API Manager: `http://localhost:20128/dashboard/api-manager`
3. Trong Bridge, thẻ **OmniRoute** ở mục **Overview** sẽ hiển thị `Online` khi OmniRoute đã sẵn sàng.

---

## 4. Cách lấy API Key

1. Mở mục **Connections** trên Bridge (hoặc bấm **Lấy API Key** ngay ở mục **Overview**).
2. Bấm nút **Lấy API Key** bên cạnh ô nhập OmniRoute API Key — trình duyệt sẽ mở trực tiếp `http://localhost:20128/dashboard/api-manager` trong một **tab mới** (không làm mất dữ liệu bạn đang nhập).
3. Tạo hoặc sao chép khóa API trong OmniRoute API Manager.
4. Quay lại Bridge, bấm nút **📋 Dán** (hoặc dán bằng `Ctrl+V`), kiểm tra phản hồi định dạng hợp lệ rồi bấm **Kiểm tra kết nối & tải model**.

**Phân biệt hai loại khóa:**
- **OmniRoute API Key:** dùng để Bridge và OpenClaw gọi API qua OmniRoute.
- **OpenClaw Gateway Token:** dùng để xác thực OpenClaw Control UI với Gateway (`ws://127.0.0.1:18789`) — **không** nhập vào ô OmniRoute API Key.

---

## 5. Cách chọn `auto:free`

1. Sau khi kết nối OmniRoute thành công, chuyển sang mục **OmniRoute Models**.
2. Ở nhóm **1. Automatic Routing**, chọn **`auto:free`**.
3. Bridge kiểm tra theo thứ tự nghiêm ngặt:
   - Native alias `auto:free` được OmniRoute xác minh miễn phí;
   - Combo chỉ gồm các model miễn phí đã xác minh;
   - Model miễn phí đầu tiên đã được xác minh từ metadata của OmniRoute.
4. Bridge hiển thị rõ ánh xạ thực tế (`auto:free → <model>`). Nếu phiên bản OmniRoute hiện tại chưa có model/combo nào được xác minh miễn phí, Bridge sẽ đánh dấu **`auto:free` chưa khả dụng** kèm hướng dẫn cấu hình — tuyệt đối không ghi model ID giả và không tự chuyển sang model trả phí.

---

## 6. Cách cấu hình OpenClaw

1. Nếu chưa khởi tạo OpenClaw lần đầu, chạy trong PowerShell:
   ```powershell
   openclaw.cmd onboard
   openclaw.cmd gateway install
   ```
2. Trong Bridge (**Connections** hoặc **OmniRoute Models**), chọn model mong muốn (khuyến nghị `auto:free` hoặc model có nhãn `Free`).
3. Bấm **Áp dụng cấu hình OpenClaw** (tùy chọn tick *Restart OpenClaw sau khi áp dụng*).
4. Bridge tự động:
   - Lấy đúng đường dẫn config qua `openclaw config file --json`;
   - Tạo bản sao lưu nguyên vẹn (`.bak`) trước khi thay đổi;
   - Validate cấu hình nháp bằng `openclaw config validate --json`;
   - Thay thế nguyên tử, validate lại và **tự động rollback** nếu có lỗi;
   - Bảo toàn các provider/fallback không liên quan.
5. Bạn có thể xem danh sách và khôi phục bản sao lưu an toàn tại mục **OpenClaw Control Center**.

---

## 7. Cách sử dụng AI Chat

1. Mở mục **AI Chat** trên thanh điều hướng.
2. Bấm **+ Mới** để tạo hội thoại (hoặc chọn lại hội thoại cũ — lịch sử tự động khôi phục sau khi khởi động lại Bridge).
3. Chọn model (`auto:free` hoặc model từ danh mục OmniRoute).
4. Nhập prompt và nhấn `Enter` (`Shift+Enter` để xuống dòng):
   - Hỗ trợ streaming SSE theo thời gian thực và nút **Dừng (Stop)**;
   - Render Markdown an toàn (chống XSS), hỗ trợ code block có nút **Sao chép**;
   - Hỗ trợ **Sao chép phản hồi**, **Tạo lại (Regenerate)**, **Đổi tên**, **Xóa** và **Export Markdown/JSON**.

---

## 8. Cách sử dụng Agent Workspace

1. Mở mục **Agent Workspace** để xem danh sách agent thực tế từ `openclaw agents list --json` và trạng thái automations/cron.
2. Chọn agent, nhập yêu cầu tác vụ (và tùy chọn model override hoặc `--local`), sau đó bấm **Run Task**.
3. Nếu tác vụ chứa dấu hiệu nhạy cảm (xóa file, ghi đè dữ liệu, chạy lệnh hệ thống, gửi dữ liệu ra ngoài, đổi cấu hình, dùng model trả phí), Bridge bắt buộc mở **hộp thoại xác nhận quyền** trước khi chạy.
4. Theo dõi kết quả, log tác vụ hoặc bấm **Dừng** khi tác vụ đang chạy.

---

## 9. Cách chuyển Dark Mode

- Mặc định Bridge mở bằng **Dark Mode** trong lần truy cập đầu tiên.
- Bấm nút chuyển **Dark / Light / System** ngay trên thanh điều hướng phía trên (hoặc trong mục **Settings**).
- Lựa chọn giao diện được lưu trong `localStorage` (chỉ lưu tên theme, không chứa bất kỳ thông tin xác thực nào) và giữ nguyên sau khi tải lại trang.

---

## 10. Xử lý lỗi và bảo vệ thông tin xác thực

### Bảo mật thiết kế sẵn
- Chỉ bind `127.0.0.1`, chặn DNS rebinding (`Host` check), chặn Cross-Origin / `Sec-Fetch-Site: cross-site` trên mọi API và chặn yêu cầu ghi không phải `application/json`.
- **OmniRoute API Key** chỉ tồn tại trong ô nhập mật khẩu trình duyệt và bộ nhớ RAM của phiên Bridge (hoặc file cấu hình OpenClaw khi bạn chủ động bấm Áp dụng). Không lưu vào `localStorage`, `sessionStorage`, URL, lịch sử chat hay log.
- Mọi Runtime Logs và kết quả tác vụ đều đi qua bộ lọc `redact()` che giấu API key, Gateway token, `Bearer`/`Basic`, URL credentials và Private Key.

### Xử lý sự cố thường gặp
Xem hướng dẫn chi tiết tại [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) và hướng dẫn người dùng tại [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

---

## Tài liệu dự án
- [Hướng dẫn cài đặt (Installation Guide)](docs/INSTALLATION.md)
- [Hướng dẫn sử dụng (User Guide)](docs/USER_GUIDE.md)
- [Xử lý sự cố (Troubleshooting Guide)](docs/TROUBLESHOOTING.md)
- [Kiến trúc hệ thống (Architecture)](docs/ARCHITECTURE.md)
- [Lộ trình phát triển (Roadmap)](docs/ROADMAP.md)
- [Quyết định kỹ thuật (Decisions)](docs/DECISIONS.md)
- [Báo cáo kiểm thử (Test Report)](docs/TEST_REPORT.md)
- [Lịch sử thay đổi (Changelog)](CHANGELOG.md)
