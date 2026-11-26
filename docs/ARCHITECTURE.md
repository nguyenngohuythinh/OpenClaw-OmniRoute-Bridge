# ARCHITECTURE.md — Kiến trúc OpenClaw-OmniRoute-Bridge V3.0

## 1. Tổng quan hệ thống
OpenClaw-OmniRoute-Bridge là một ứng dụng web local-first chạy trên `127.0.0.1` (mặc định cổng `3000`), đóng vai trò **AI Personal Control Center** kết nối người dùng với:
- **OmniRoute** (`http://127.0.0.1:20128`, OpenAI-compatible API `/v1` và trang quản trị `/dashboard/api-manager`).
- **OpenClaw CLI & Gateway** (`openclaw.cmd` trên Windows / `openclaw` trên Unix, Gateway mặc định `ws://127.0.0.1:18789`).

```text
Browser (Dark/Light/System UI — EJS + Vanilla JS + CSS Tokens)
  │  HTTP (localhost/127.0.0.1 only, Host/Origin/Fetch-Metadata/CSP guards)
  ▼
Bridge Express Server (src/server.ts)
  ├── /api/system/*     → HealthService (6 thực thể sức khỏe)
  ├── /api/omniroute/*  → OmniRouteService (models, classification, Strict Free routing, test, provider status)
  ├── /api/openclaw/*   → OpenClawService + ConfigService (status, start/stop/restart, configure, backups, logs)
  ├── /api/chat/*       → ChatService + ConversationStore (SSE streaming, abort, local JSON history)
  ├── /api/agents/*     → AgentService (OpenClaw CLI agents/tasks/cron, permission confirmation)
  └── /api/usage/*      → UsageService (local Bridge session metrics + OpenClaw usage-cost + cost policy)
```

## 2. Cấu trúc Backend (`src/`)
- `src/index.ts`: Khởi tạo HTTP server trên `127.0.0.1`, xử lý `EADDRINUSE` và tín hiệu dừng `SIGINT`/`SIGTERM`.
- `src/server.ts`: Lắp ráp service, security middleware (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `CSP`, `Host` validation, `Origin` & `Sec-Fetch-Site` API guards, `application/json` validation cho mutations), routes và bộ xử lý lỗi an toàn không rò rỉ thông tin nhạy cảm.
- `src/config/bridge.config.ts`: Cấu hình runtime (port, timeout, đường dẫn dữ liệu local, URL OmniRoute và API Manager mặc định).
- `src/services/process.service.ts`: Thực thi CLI bất đồng bộ bằng `cross-spawn`, hỗ trợ `.cmd` trên Windows, giới hạn dung lượng output, timeout/AbortSignal và dọn dẹp đúng cây tiến trình con (`taskkill /pid /t /f` trên Windows).
- `src/services/config.service.ts`: Giao dịch ghi cấu hình OpenClaw an toàn (lấy đường dẫn qua `openclaw config file --json`, chống `$include`/symlink, khóa `.bridge.lock`, validate bản nháp, tạo backup `.bak`, atomic rename, validate sau ghi, rollback tự động nếu lỗi).
- `src/services/openclaw.service.ts`: Phát hiện phiên bản/trạng thái/PID/port/uptime (nếu có), điều khiển `start`/`stop`/`restart` với khóa độc quyền (`OPENCLAW_BUSY`) và giới hạn thời gian 90s, đọc logs có redaction.
- `src/services/omniroute.service.ts`: Chuẩn hóa URL `/v1`, tải danh mục model từ `GET /v1/models`, phân loại pricing tier (`free`, `free_tier`, `paid`, `unverified`), phân giải chế độ `auto:free` theo Strict Free Policy, kiểm tra provider status không spam inference, gọi `/v1/chat/completions` (non-stream và SSE stream).
- `src/services/chat.service.ts` & `src/services/storage.service.ts`: Quản lý hội thoại cục bộ trong thư mục dữ liệu local (`data/`, được gitignore), tuyệt đối không lưu API key hoặc token.
- `src/services/agent.service.ts`: Truy vấn `openclaw agents list`, `openclaw cron list`, chạy tác vụ `openclaw agent` an toàn có abort, lịch sử chạy cục bộ và kiểm tra cờ xác nhận quyền cho hành động nhạy cảm.
- `src/services/usage.service.ts`: Theo dõi thống kê request/token thực tế đi qua Bridge, đọc `openclaw gateway usage-cost --json` khi có sẵn và áp dụng cài đặt Cost Protection (`strictFreeMode`).
- `src/services/log.service.ts`: Ring buffer log thao tác của Bridge và hàm `redact()` che phủ API key, Bearer/Basic auth, URL credentials, PEM keys, JSON escaped secrets.

## 3. Cấu trúc Frontend (`src/views/`, `src/public/`)
- `src/views/index.ejs`: Khung ứng dụng AI Control Center với Sidebar 9 mục (Desktop) + Mobile drawer/topbar, Theme Switcher (Dark/Light/System) và 9 view tích hợp.
- `src/public/css/style.css`: Hệ thống design token bằng CSS Variables (`[data-theme="dark"]`, `[data-theme="light"]`), chuẩn hóa component (Button, Input, Select, Card, Status Badge, Modal, Toast, Loading/Empty/Error States, Tooltip, Dropdown).
- `src/public/js/control-center-state.js`: Logic thuần chia sẻ giữa trình duyệt và Node tests (poller, dịch mã lỗi tiếng Việt + hướng dẫn khắc phục, phân loại trạng thái, Markdown sanitizer, bộ lọc model & Strict Free helper).
- `src/public/js/dashboard.js`: Điều phối giao diện, state bộ nhớ tạm (RAM only cho API key), chuyển tab/mục, theme persistence, streaming chat, Agent Workspace và Usage Dashboard.

## 4. Mô hình bảo mật
- Chỉ lắng nghe `127.0.0.1`, từ chối DNS rebinding qua kiểm tra `Host` header.
- Trang HTML và tài sản tĩnh cho phép điều hướng GET/HEAD trên loopback; mọi API (`/api/*`) và mọi yêu cầu ghi đều chặn cross-origin và `Sec-Fetch-Site: cross-site`.
- API key của OmniRoute chỉ nằm trong ô input mật khẩu ở trình duyệt và bộ nhớ RAM tạm thời của Bridge khi cần, hoặc được ghi vào cấu hình OpenClaw khi người dùng bấm Áp dụng. Không lưu vào `localStorage`, `sessionStorage`, URL, log hay lịch sử chat.
- Markdown trong AI Chat được render bằng parser thoát toàn bộ HTML gốc và chỉ cho phép liên kết `http:`/`https:`, không dùng `innerHTML` với HTML chưa làm sạch.
