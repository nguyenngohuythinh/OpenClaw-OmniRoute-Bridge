# TEST_REPORT.md — Báo cáo kiểm thử OpenClaw-OmniRoute-Bridge V3.0

## 1. Môi trường kiểm thử
- **Hệ điều hành:** Windows 10/11 (PowerShell Execution Policy chặn `.ps1` → sử dụng `npm.cmd`, `openclaw.cmd`).
- **Runtime:** Node.js `v24.22.1`, npm `11.19.1`, TypeScript `7.0.2`.
- **Thành phần thực tế trên máy:**
  - `OpenClaw 2026.11.4 (d843d6a)` tại `openclaw.cmd` (Gateway service chưa cài, không sửa đổi `~/.openclaw/openclaw.json` thực tế).
  - `OmniRoute` đang chạy trên `127.0.0.1:20128` (432 models khả dụng khi có cấu hình).
- **Trình duyệt kiểm thử:** Google Chrome và Microsoft Edge (headless CDP).

## 2. Kết quả Automated Tests (`npm.cmd test`)
- **Build (`tsc`):** PASS (0 lỗi, `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`).
- **Tổng số bài kiểm thử:** **44 passed, 0 failed, 0 skipped**.
  - `test/foundation.test.mjs`: 23/23 PASS (bao gồm Windows `.cmd` shim có khoảng trắng).
  - `test/control-center.test.mjs`: 15/15 PASS (runtime lock, deadline cancellation, two-tab operation, poller, log masking).
  - `test/v3-control-center.test.mjs`: 6/6 PASS:
    1. Phân loại model không đoán miễn phí theo tên, kiểm chứng combo và phân giải `auto:free` / `auto:best-coding`.
    2. Giao diện HTML chứa nút **Lấy API Key** (`http://localhost:20128/dashboard/api-manager`, `target="_blank"`, `rel="noopener noreferrer"`), đủ 9 mục điều hướng, Theme resolver và bộ kiểm tra định dạng API key.
    3. Bảo mật Markdown chống XSS (`<script>`, `<img onerror>`, `javascript:` URL).
    4. End-to-end: Health 6 thành phần + uptime, Strict Free Mode chặn paid/unverified, `auto:free` ghi đúng model xác minh (không ghi ID giả), Backup list + Restore + chống path traversal, SSE streaming chat + redaction + xử lý 429 quota + export không lộ secret + Usage tracking + khôi phục hội thoại sau restart.
    5. Agent Workspace: đọc danh sách agent thực, phát hiện rủi ro (`PERMISSION_CONFIRMATION_REQUIRED`), chạy tác vụ an toàn có redaction, dừng tác vụ đang chạy.
    6. Security regression: chặn `Sec-Fetch-Site: cross-site`, `Origin` lạ và non-JSON POST trên toàn bộ endpoint V3 mới.

## 3. Kết quả kiểm thử Windows & Trình duyệt thực tế (Chrome & Edge)
| Hạng mục | Google Chrome | Microsoft Edge | Ghi chú |
| --- | --- | --- | --- |
| Tải trang `/` trên `127.0.0.1` | PASS | PASS | 0 console errors, 0 page errors, 0 HTTP 4xx/5xx |
| Mặc định Dark Mode lần đầu | PASS (`dark`) | PASS (`dark`) | Áp dụng trước paint qua `/js/theme-init.js` |
| Chuyển Light & System Theme | PASS | PASS | Lưu `bridge_theme_preference` vào `localStorage` |
| Giữ Theme sau Reload | PASS (`light`) | PASS (`light`) | Khôi phục chính xác sau `Page.reload()` |
| Nút Lấy API Key | PASS | PASS | `http://localhost:20128/dashboard/api-manager`, `_blank`, `noopener noreferrer` |
| Đủ 9 khu vực điều hướng | PASS (9/9) | PASS (9/9) | Chuyển mượt không lỗi JS |
| Responsive Mobile (390×844) | PASS | PASS | Nút menu hiện rõ, `overflowX: false` |
| Live API `/api/system/health` | PASS | PASS | Bridge online, OpenClaw 2026.11.4 detected, OmniRoute online (432 models) |

## 4. Giới hạn kiểm chứng thực tế
- Không tự ý thay đổi `~/.openclaw/openclaw.json` thật hoặc cài/khởi chạy Windows Scheduled Task cho OpenClaw trên máy người dùng khi chưa có phép; các thao tác ghi/backup/rollback và vòng đời Start/Stop/Restart đã được kiểm chứng đầy đủ qua fixture cô lập trên Windows.
