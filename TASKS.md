# TASKS.md — OpenClaw-OmniRoute-Bridge V3.0

Trạng thái hợp lệ: `TODO` | `IN_PROGRESS` | `BLOCKED` | `DONE` | `VERIFIED`

## Phase 0 — Project Audit
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P0-T01 | Repository Audit (git status, branches, PR #1 & #2, source code) | VERIFIED | Base: `origin/feature/openclaw-control-center` (`c17f2a4`), nhánh mới: `feature/v3-personal-ai-control-center` |
| P0-T02 | Environment Audit (Node, npm.cmd, Git, OpenClaw CLI, OmniRoute, ports) | VERIFIED | Node v24.22.1, npm 11.19.1, OpenClaw 2026.11.4 (`openclaw.cmd`), OmniRoute online trên `:20128` |
| P0-T03 | Baseline Testing (`npm.cmd ci`, build, tests) | VERIFIED | 38/38 baseline tests passed, 0 failed, 0 skipped |

## Phase 1 — Complete V2 Foundation
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P1-T01 | System Health (Bridge, OpenClaw, Gateway, OmniRoute, API, Active model; Online/Offline/Error/Unknown/Not Installed) | VERIFIED | 6 thẻ sức khỏe + `state`/`gatewayState` chuẩn hóa, xác minh live trên Windows |
| P1-T02 | Runtime Management (Start/Stop/Restart/Refresh, PID, Port, Version, Uptime nếu có nguồn tin cậy) | VERIFIED | Bổ sung `uptimeSeconds` từ Gateway JSON nếu có (ngược lại `null` / `Chưa xác định`) |
| P1-T03 | Configuration Safety (schema, backup, validate, rollback, danh sách & khôi phục backup an toàn) | VERIFIED | Bổ sung `GET /api/openclaw/backups` & `POST /api/openclaw/restore` có chống path traversal + validate 2 lớp |
| P1-T04 | Error Handling and Logs (tiếng Việt, hướng dẫn khắc phục, Live Logs, auto-refresh, auto-scroll, redact, timeout) | VERIFIED | Đầy đủ mã lỗi V2/V3 tiếng Việt + hướng dẫn khắc phục riêng biệt |

## Phase 2 — API Key User Experience
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P2-T01 | API Key Manager Button ("Lấy API Key" -> `http://localhost:20128/dashboard/api-manager`, tab mới, `noopener noreferrer`, icon External Link) | VERIFIED | Xác minh DOM/thuộc tính & giao diện trực tiếp trên Chrome & Edge |
| P2-T02 | API Input Improvements (hiện/ẩn key, dán clipboard, kiểm tra định dạng, hướng dẫn phân biệt với Gateway token) | VERIFIED | Chỉ lưu trong RAM phiên hiện tại, không lưu storage/URL/log |

## Phase 3 — Auto Free Model System
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P3-T01 | Model Discovery (`GET /v1/models` + metadata pricing/tier/combo/provider thực tế) | VERIFIED | Kiểm chứng live 432 models từ OmniRoute local và unit/integration tests |
| P3-T02 | Model Selector (Automatic Routing, Free Models, All Models, Custom Model, tìm kiếm, lọc, refresh giữ lựa chọn, test) | VERIFIED | Bộ chọn 4 nhóm + kiểm tra Custom Model qua `/api/omniroute/validate-model` |
| P3-T03 | Strict Free Routing (`auto:free` luôn hiện, ánh xạ xác minh hoặc báo chưa khả dụng, không fallback paid, không đoán theo tên) | VERIFIED | Chặn paid/unverified bằng `403 STRICT_FREE_BLOCKED`, xử lý 429 `QUOTA_EXHAUSTED` không fallback |

## Phase 4 — Dark Mode & UI/UX Redesign
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P4-T01 | Theme System (Dark mặc định, Light, System, toggle trên navbar, lưu `localStorage` không chứa secret) | VERIFIED | Xác minh mặc định Dark, chuyển Light/System & persistence sau reload trên Chrome & Edge |
| P4-T02 | Color System (chuẩn bảng màu Dark `#0D1117`/`#111827`/`#161B22`/`#6366F1` & Light `#F6F8FA`/`#FFFFFF`/`#4F46E5`) | VERIFIED | CSS Variables + `theme-init.js` CSP-safe không nháy sáng |
| P4-T03 | Application Navigation (9 khu vực: Overview, Connections, Control Center, Models, AI Chat, Agent Workspace, Usage & Cost, Logs, Settings) | VERIFIED | Desktop sidebar + Mobile responsive menu (0 overflow ngang ở 390px) |
| P4-T04 | UI Components (Button, Input, Select, Card, Status Badge, Modal, Toast, Loading/Empty/Error States, Tooltip, Dropdown) | VERIFIED | Vanilla JS + CSS + EJS nhẹ, không mock data |

## Phase 5 — AI Chat Workspace
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P5-T01 | Chat Interface (sidebar hội thoại, tạo/đổi tên/xóa, chọn model, prompt, Markdown an toàn, code block, copy, regenerate, stop) | VERIFIED | `renderSafeMarkdown` thoát toàn bộ HTML & chặn `javascript:` URL |
| P5-T02 | Chat Backend (`/v1/chat/completions`, SSE streaming, timeout, abort, Strict Free Guard, redact API key) | VERIFIED | Xác minh SSE streaming, stop, 429 quota và redaction trong test |
| P5-T03 | Conversation Storage (lưu cục bộ `data/conversations.json`, khôi phục sau restart, export MD/JSON, xóa theo yêu cầu) | VERIFIED | Xác minh khôi phục sau restart và export không chứa secret |

## Phase 6 — Agent Workspace
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P6-T01 | Agent Dashboard (đọc dữ liệu thực từ `openclaw agents list --json` & `openclaw cron list --json`) | VERIFIED | Không tạo dữ liệu giả khi Gateway dừng |
| P6-T02 | Task Management (Create/Run/Stop Task qua `openclaw agent`, Task History, Logs, Result) | VERIFIED | Xác minh chạy tác vụ, redaction và dừng tác vụ đang chạy qua AbortSignal |
| P6-T03 | Permission Control (phát hiện rủi ro & hộp thoại xác nhận cho xóa file, ghi đè, lệnh hệ thống, gửi ngoài, đổi config, paid model) | VERIFIED | Chặn `409 PERMISSION_CONFIRMATION_REQUIRED` khi chưa xác nhận |

## Phase 7 — Free Usage & Cost Management
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P7-T01 | Usage Dashboard (requests, success/fail, tokens, provider, model, estimated cost, free quota — `Not Available` nếu không có) | VERIFIED | Kết hợp telemetry thực của Bridge + `openclaw gateway usage-cost --json` |
| P7-T02 | Cost Protection (Strict Free Mode, free-only filter, paid warning, quota warning, phân loại 4 tier) | VERIFIED | Xuyên suốt Models, Chat, Agent và Settings |
| P7-T03 | Provider Status (bảng trạng thái provider chỉ đọc từ catalog, không spam inference) | VERIFIED | `GET /api/omniroute/providers` xác nhận 0 inference request |

## Phase 8 — Testing & Quality Assurance
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P8-T01 | Automated Testing (Unit, Integration, API, UI Smoke, Security Regression, Windows Compatibility) | VERIFIED | 44/44 tests passed (38 V2 + 6 bộ test V3 toàn diện), 0 failed, 0 skipped |
| P8-T02 | Windows Acceptance (build, start, OmniRoute live 432 models, OpenClaw 2026.11.4 `.cmd`, không sửa config thật) | VERIFIED | Hoàn tất trên Windows 10/11 Node v24.22.1 |
| P8-T03 | Browser Testing (Chrome & Edge, Desktop 1440px & Mobile 390px, 0 console/network errors, theme persistence, screenshots) | VERIFIED | 0 console errors, 0 page errors, 0 failed HTTP requests trên cả Chrome và Edge |

## Phase 9 — Documentation & Release Preparation
| ID | Task | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| P9-T01 | Hoàn thiện tài liệu tiếng Việt (`README.md`, Installation, User Guide, Troubleshooting, Architecture, Roadmap, Decisions, Test Report, Changelog) & nâng version `3.0.0` | VERIFIED | Không tự ý merge PR, push lên `main` hay publish |
