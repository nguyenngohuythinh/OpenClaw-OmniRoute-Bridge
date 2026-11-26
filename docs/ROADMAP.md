# ROADMAP.md — Lộ trình OpenClaw-OmniRoute-Bridge V3.0

## V1.0 — Khởi tạo (đã có trên `main`)
- Kết nối cơ bản tới OmniRoute `/v1/models`, chọn model và ghi cấu hình OpenClaw.

## V2.0 — Foundation & OpenClaw Control Center (PR #1 & PR #2)
- Kiểm tra sức khỏe hệ thống, quản lý vòng đời Gateway (Start/Stop/Restart) có giới hạn thời gian và khóa độc quyền.
- Giao dịch ghi cấu hình an toàn (lock, backup, candidate validation, atomic rename, rollback).
- Live logs có redaction thông tin nhạy cảm và bảo mật local-only (Host/Origin/Sec-Fetch-Site/CSP).

## V3.0 — AI Personal Control Center (Nhánh `feature/v3-personal-ai-control-center`)

### Giai đoạn 1 — Hoàn thiện nền tảng V2
- Đầy đủ 6 chỉ báo sức khỏe: Bridge, OpenClaw, OpenClaw Gateway, OmniRoute, API Connection, Active Model.
- Phân biệt rõ trạng thái: Online, Offline, Error, Unknown, Not Installed.
- Hiển thị uptime khi có nguồn dữ liệu thực tế; hỗ trợ thông báo lỗi và hướng dẫn khắc phục tiếng Việt đầy đủ.

### Giai đoạn 2 — Trải nghiệm API Key thân thiện & an toàn
- Nút **Lấy API Key** mở trực tiếp `http://localhost:20128/dashboard/api-manager` trên tab mới.
- Hiện/ẩn API key, dán nhanh từ clipboard, kiểm tra định dạng, hướng dẫn phân biệt với Gateway token.

### Giai đoạn 3 — Hệ thống Auto Free Model & Strict Free Routing
- Khám phá model từ `GET /v1/models` cùng metadata thực tế (pricing/free tier/provider/combos nếu có).
- Bộ chọn 4 nhóm: Automatic Routing (`auto:free`, `auto`, `auto:best-coding` khi hợp lệ), Free Models, All Models, Custom Model.
- Strict Free Mode mặc định: chặn fallback sang trả phí, không đoán miễn phí theo tên, yêu cầu xác nhận khi thử model trả phí/chưa xác minh.

### Giai đoạn 4 — Giao diện AI Control Center & Theme System
- Hỗ trợ Dark (mặc định), Light và System Theme lưu bằng `localStorage`.
- Điều hướng 9 khu vực: Overview, Connections, OpenClaw Control Center, OmniRoute Models, AI Chat, Agent Workspace, Usage & Cost, Logs, Settings.
- Hệ thống UI components chuẩn hóa, responsive Desktop & Mobile, hỗ trợ bàn phím.

### Giai đoạn 5 — AI Chat Workspace
- Giao diện trò chuyện đầy đủ: danh sách hội thoại, tạo/đổi tên/xóa, chọn model, Markdown an toàn, code block, copy, regenerate, stop generation.
- Backend gọi `/v1/chat/completions` có hỗ trợ SSE streaming, abort, timeout và lưu lịch sử cục bộ.

### Giai đoạn 6 — Agent Workspace
- Đọc danh sách agent, cron/automations và trạng thái thực từ OpenClaw CLI.
- Thực thi tác vụ agent an toàn có giới hạn thời gian, hủy tiến trình, lịch sử/log tác vụ và hộp thoại xác nhận quyền cho hành động nhạy cảm.

### Giai đoạn 7 — Usage, Cost Protection & Provider Status
- Bảng điều khiển Usage & Cost hiển thị dữ liệu thực tế (Bridge telemetry cục bộ, OpenClaw `usage-cost`, OmniRoute metadata), đánh dấu rõ `Not Available`/`Unknown` nếu không có dữ liệu.
- Trạng thái provider không spam inference request.

### Giai đoạn 8 & 9 — Kiểm thử toàn diện & Tài liệu V3.0
- Mở rộng bộ test tự động (unit, integration, API, security, Windows, UI smoke).
- Kiểm thử thực tế trên Windows và trình duyệt Chrome/Edge.
- Hoàn thiện README, hướng dẫn cài đặt/sử dụng/xử lý lỗi và báo cáo kiểm thử.
