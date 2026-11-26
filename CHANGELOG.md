# CHANGELOG.md

Tất cả các thay đổi quan trọng của **OpenClaw-OmniRoute-Bridge** được ghi nhận tại đây.

## [3.0.0] — AI Personal Control Center (Nhánh `feature/v3-personal-ai-control-center`)
### Added
- **System Health 6 thành phần (`GET /api/system/health`):** Bridge, OpenClaw CLI, OpenClaw Gateway, OmniRoute, API Connection và Active Model với trạng thái chuẩn hóa (`Online`, `Offline`, `Error`, `Unknown`, `Not Installed`) cùng trích xuất `uptimeSeconds` từ dữ liệu thực nếu có.
- **Backup & Rollback Manager (`GET /api/openclaw/backups`, `POST /api/openclaw/restore`):** Liệt kê và khôi phục bản sao lưu `.bak` an toàn (chống path traversal, tạo safety backup và validate trước/sau khi ghi).
- **API Key Manager UX:** Nút **Lấy API Key** mở `http://localhost:20128/dashboard/api-manager` trong tab mới (`rel="noopener noreferrer"`, icon External Link), nút hiện/ẩn key, dán từ clipboard, kiểm tra định dạng theo thời gian thực và hướng dẫn phân biệt với OpenClaw Gateway token.
- **Auto Free Model System & Strict Free Mode (`POST /api/omniroute/models`, `/validate-model`, `GET /api/omniroute/providers`):**
  - Phân loại model theo metadata thực (`free`, `free_tier`, `paid`, `unverified`), không đoán miễn phí theo tên.
  - Bộ chọn 4 nhóm: Automatic Routing (`auto:free`, `auto`, `auto:best-coding` khi được hỗ trợ), Free Models, All Models (tìm kiếm, lọc provider, lọc free), Custom Model (validate trước khi áp dụng).
  - Strict Free Mode mặc định chặn tự động fallback sang model trả phí và yêu cầu xác nhận khi chọn model trả phí/chưa xác minh giá.
- **Dark / Light / System Theme & V3 UI Redesign:**
  - Mặc định Dark Mode (`#0D1117`, `#111827`, `#161B22`, `#6366F1`), hỗ trợ Light Mode và System Theme lưu bằng `localStorage` qua `theme-init.js` (CSP-safe).
  - Điều hướng 9 khu vực (Desktop sidebar + Mobile responsive menu) và bộ UI components chuẩn hóa (Modal, Toast, Badge, Dropdown, Empty/Error states).
- **AI Chat Workspace (`/api/chat/*`):** Quản lý nhiều hội thoại lưu cục bộ (`data/conversations.json`), SSE streaming, Stop generation, Regenerate, Markdown renderer chống XSS, sao chép code block và export Markdown/JSON.
- **Agent Workspace (`/api/agents/*`):** Đọc danh sách agent & automations thực tế từ OpenClaw CLI, chạy/dừng tác vụ agent có lịch sử/log và hộp thoại xác nhận quyền cho hành động rủi ro.
- **Usage & Cost Dashboard (`/api/usage/*`) & Settings (`/api/system/settings`):** Theo dõi request/token thực tế, kết hợp `openclaw gateway usage-cost --json`, hiển thị `Not Available` khi API không cung cấp dữ liệu.
- **Tài liệu V3.0 & Kiểm thử:** Bộ test V3 toàn diện (44/44 pass), kiểm thử trình duyệt Chrome & Edge trên Windows, cùng các tài liệu `README.md`, `INSTALLATION.md`, `USER_GUIDE.md`, `TROUBLESHOOTING.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `TEST_REPORT.md`, `AGENTS.md`, `TASKS.md`, `PROGRESS.md`.

### Fixed
- Khắc phục lỗi phương thức mặc định trong helper `api()` của frontend khiến các request GET không tham số bị gửi thành POST.
- Bổ sung `favicon.svg` và xử lý `204` cho `/favicon.ico` để không phát sinh lỗi 404 trên trình duyệt.
- Tăng timeout CLI trên Windows (`25s` mặc định, `20s` cho `agents list`) phù hợp với thời gian khởi động lạnh của `openclaw.cmd`.

## [2.0.0] — V2 Foundation & OpenClaw Control Center (PR #1 & PR #2)
### Added
- System health endpoint, OpenClaw runtime controls (Start/Stop/Restart) có khóa độc quyền và timeout 90s.
- Giao dịch ghi cấu hình an toàn (`ConfigService`), live runtime logs có redaction và bảo mật local-only.
- 38 bài kiểm thử tự động nền tảng & control center.

## [1.0.0] — Initial Release (`main`)
### Added
- Giao diện web Express + EJS kết nối OmniRoute `/v1/models`, chọn model và cập nhật cấu hình OpenClaw.
