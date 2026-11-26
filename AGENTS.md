# AGENTS.md — Quy tắc làm việc cho AI Agent

## 1. Mục tiêu dự án
**OpenClaw-OmniRoute-Bridge V3.0 — AI Personal Control Center** là ứng dụng web chạy local (`127.0.0.1`), giúp người dùng Windows kết nối OmniRoute, quản lý OpenClaw Gateway, khám phá và chọn model miễn phí (`auto:free` Strict Free Mode), trò chuyện AI, quản lý Agent Workspace và theo dõi chi phí/sử dụng.

## 2. Nguyên tắc bắt buộc
- **Local-first & Bảo mật:** Chỉ bind `127.0.0.1`. Giữ nguyên host check, origin/Sec-Fetch-Site guards, CSP và JSON content-type guards trong `src/server.ts`.
- **Không lộ bí mật:** Không bao giờ lưu API key, Gateway token hoặc secret trong `localStorage`, `sessionStorage`, URL, log, Git, hoặc file tài liệu (`AGENTS.md`, `TASKS.md`, `PROGRESS.md`, `docs/*`).
- **Phân biệt khóa:** Không nhầm lẫn **OmniRoute API key** (xác thực với OmniRoute API) với **OpenClaw Gateway token** (xác thực với OpenClaw Gateway).
- **Bảo toàn hành vi V2:** Không phá vỡ các API hiện có (`/api/system/health`, `/api/openclaw/*`, `/api/omniroute/*`) và giữ toàn bộ 38 bài kiểm thử nền tảng + control center luôn xanh.
- **Không tự tạo dữ liệu giả:** Nếu API/CLI không cung cấp số liệu (uptime, usage, cost, free quota, provider status, agent tasks), hiển thị rõ `Unknown` / `Not Available` / trạng thái chưa khả dụng.
- **Strict Free Mode:** Không bao giờ tự động fallback sang model trả phí. Không đoán model miễn phí chỉ dựa vào tên. Không coi giá chưa xác minh là miễn phí. Không tự gửi inference test tới model trả phí khi chưa được người dùng xác nhận.
- **Tương thích Windows:** Dùng `npm.cmd` và `openclaw.cmd` khi PowerShell Execution Policy chặn `.ps1`. Không tự thay đổi Execution Policy hệ thống. Không tự ý sửa `~/.openclaw/openclaw.json` thực tế của người dùng khi chưa được phép.
- **Không thêm framework nặng:** Tiếp tục dùng TypeScript + Express + EJS + Vanilla JS + CSS Variables.

## 3. Quy trình Git
- Branch phát triển V3.0: `feature/v3-personal-ai-control-center` (tạo từ `origin/feature/openclaw-control-center`, commit `c17f2a4`).
- Commit theo từng nhóm task đã build và pass test với prefix chuẩn (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`).
- Không tự ý merge PR, force push, `reset --hard`, xóa branch người dùng, push trực tiếp lên `main`, hoặc publish/deploy.

## 4. Quy trình thực hiện mỗi Task
1. Đọc `TASKS.md` và `PROGRESS.md` để nắm ngữ cảnh mới nhất.
2. Cập nhật trạng thái task sang `IN_PROGRESS`.
3. Triển khai sạch, có kiểu dữ liệu chặt chẽ (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`).
4. Chạy `npm.cmd test` (`tsc` + `node --test test/*.test.mjs`).
5. Cập nhật `TASKS.md`, `PROGRESS.md`, `docs/DECISIONS.md` (nếu có quyết định kiến trúc), `docs/TEST_REPORT.md` và `CHANGELOG.md`.
6. Commit khi hoàn thành một nhóm task đạt kiểm thử.
