# DECISIONS.md — Quyết định kỹ thuật quan trọng

## ADR-001: Chọn `origin/feature/openclaw-control-center` làm nền tảng V3.0
- **Bối cảnh:** Trên repository, `main` đang ở V1.0 (`232f6fc`), PR #1 (`feature/v2-foundation`, `2e8f319`) và PR #2 (`feature/openclaw-control-center`, `c17f2a4`) chưa merge; PR #2 xây dựng trực tiếp trên PR #1 và có 38/38 tests pass trên Windows.
- **Quyết định:** Tạo nhánh `feature/v3-personal-ai-control-center` trực tiếp từ `origin/feature/openclaw-control-center` (`c17f2a4`).
- **Hệ quả:** Kế thừa toàn bộ V2 foundation (config transactions, runtime controls, log redaction, security guards, 38 regression tests) mà không cần làm lại.

## ADR-002: Giữ kiến trúc Express + EJS + Vanilla JS + CSS Variables
- **Bối cảnh:** Dự án yêu cầu nhẹ, dễ cài đặt trên Windows, không cài dependency không cần thiết.
- **Quyết định:** Không thêm React/Vue/Tailwind build pipeline. Xây dựng SPA-like multi-section Control Center ngay trên EJS + ES Modules + CSS Custom Properties.
- **Hệ quả:** Build cực nhanh (`tsc`), 0 vulnerabilities, dễ test trực tiếp module logic bằng `node --test`.

## ADR-003: Phân loại model & Strict Free Routing (`auto:free`)
- **Bối cảnh:** Không được giả định `auto:free` là model ID native của mọi phiên bản OmniRoute, không được đoán miễn phí chỉ dựa vào tên model và không được coi giá chưa xác minh là miễn phí.
- **Quyết định:**
  1. Khi đọc `GET /v1/models`, giữ lại các trường metadata an toàn mà OmniRoute trả về (`id`, `owned_by`, `provider`, `pricing`, `free`, `is_free`, `tier`, `type`, `combo`, `models`, `context_length`).
  2. Phân loại tier rõ ràng thành 4 loại: `free` (xác minh miễn phí từ metadata pricing=0 hoặc `free: true`/`is_free: true`/`tier: 'free'`), `free_tier` (có hạn mức miễn phí từ metadata), `paid` (có giá > 0 hoặc `tier: 'paid'`), và `unverified` (không có metadata giá — **không** coi là miễn phí).
  3. Phân giải `auto:free` theo thứ tự: (a) Native alias `auto:free` tồn tại trong catalog trả về; (b) Combo/routing policy chỉ gồm các model đã xác minh miễn phí; (c) Chọn route miễn phí đầu tiên đã được xác minh từ metadata. Nếu không có route miễn phí nào được xác minh, đánh dấu `auto:free` là **chưa khả dụng** kèm hướng dẫn cấu hình trong OmniRoute — tuyệt đối không ghi model ID giả vào OpenClaw và không fallback sang paid/unverified model.

## ADR-004: Lưu trữ hội thoại và dữ liệu cục bộ (Local JSON Store)
- **Bối cảnh:** Phase 5 yêu cầu lưu lịch sử hội thoại, khôi phục sau restart, export, xóa và nhẹ nhàng trên Windows.
- **Quyết định:** Lưu trữ bằng file JSON có ghi nguyên tử (temp file + rename) trong thư mục `data/` (mặc định `<projectRoot>/data`, có thể cấu hình qua `BRIDGE_DATA_DIR` cho môi trường test), thêm `data/` vào `.gitignore`.
- **Hệ quả:** Không cần dependency native (như SQLite C++ build tools trên Windows), hoạt động ổn định, dễ backup/export và dễ kiểm thử cô lập.

## ADR-005: Tích hợp Agent Workspace và Usage theo đúng khả năng thực của OpenClaw 2026.11.4
- **Bối cảnh:** Kiểm tra thực tế `openclaw.cmd --help` cho thấy CLI hỗ trợ `agents list`, `agent`, `cron list`, `gateway usage-cost`.
- **Quyết định:** Chỉ gọi các lệnh CLI chính thức đã xác minh; khi CLI báo lỗi config hoặc Gateway dừng, trả về trạng thái thực và hướng dẫn khắc phục thay vì tạo dữ liệu giả. Các hành động nhạy cảm (chạy lệnh agent có tác động hệ thống, xóa dữ liệu, đổi cấu hình, dùng model trả phí) đều yêu cầu hộp thoại xác nhận rõ ràng trước khi gửi API.

## ADR-006: Bảo vệ cấu hình OpenClaw thực tế của người dùng khi kiểm thử
- **Bối cảnh:** Máy local có `~/.openclaw/openclaw.json` đang bị lỗi schema (`agents.entries must contain at least one configured agent`) và chưa được user cấp phép chỉnh sửa.
- **Quyết định:** Không sửa `~/.openclaw/openclaw.json` thực tế. Toàn bộ bài test ghi/backup/rollback chạy trong thư mục tạm cô lập với fixture CLI.
