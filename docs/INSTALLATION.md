# Hướng dẫn cài đặt — OpenClaw-OmniRoute-Bridge V3.0

## 1. Yêu cầu môi trường (Windows 10/11)
- **Node.js:** v22 trở lên (khuyến nghị Node.js 24 LTS).
- **npm:** đi kèm Node.js (ưu tiên gọi `npm.cmd` trên PowerShell nếu Execution Policy chặn script `.ps1`).
- **Git:** để clone mã nguồn.
- **OpenClaw CLI:** cài đặt toàn cục (`openclaw.cmd --version`).
- **OmniRoute:** chạy local tại `http://localhost:20128`.

## 2. Cài đặt từ mã nguồn
```powershell
git clone https://github.com/nguyenngohuythinh/OpenClaw-OmniRoute-Bridge.git
cd OpenClaw-OmniRoute-Bridge
npm.cmd ci
npm.cmd run build
```

Hoặc chạy script Windows có sẵn:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

## 3. Biến môi trường tùy chọn
Xem `.env.example` (Bridge **không** tự đọc file `.env`, bạn đặt biến trực tiếp trong shell khi cần):

| Biến | Mặc định | Mô tả |
| --- | --- | --- |
| `PORT` | `3000` | Cổng HTTP local trên `127.0.0.1` |
| `OMNIROUTE_BASE_URL` | `http://127.0.0.1:20128` | Địa chỉ OmniRoute |
| `OMNIROUTE_API_MANAGER_URL` | `http://localhost:20128/dashboard/api-manager` | URL mở khi bấm nút **Lấy API Key** |
| `OPENCLAW_COMMAND` | `openclaw.cmd` (Windows) / `openclaw` | Đường dẫn tới OpenClaw CLI |
| `BRIDGE_DATA_DIR` | `./data` | Thư mục lưu hội thoại chat, tác vụ và thống kê cục bộ (không lưu secret) |
| `OPENCLAW_PROFILE` / `OPENCLAW_STATE_DIR` / `OPENCLAW_CONFIG_PATH` | *(kế thừa)* | Chuyển nguyên sang OpenClaw CLI |

## 4. Khởi chạy và kiểm thử
```powershell
# Chạy toàn bộ bài kiểm thử tự động
npm.cmd test

# Khởi động Bridge
npm.cmd start
```
Mở trình duyệt Chrome hoặc Edge tới: **http://localhost:3000**
