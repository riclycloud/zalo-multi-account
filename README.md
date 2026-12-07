# Zalo Multi

App Zalo có thể đăng nhập **nhiều tài khoản cùng lúc**, cài được cho cả **macOS** và **Windows**.

Mỗi tài khoản chạy [Zalo Web](https://chat.zalo.me) trong một phiên (session) riêng biệt — cookie, bộ nhớ, dữ liệu đăng nhập được tách hoàn toàn, nên các tài khoản không ảnh hưởng nhau.

## Tính năng

- Thêm không giới hạn tài khoản, mỗi tài khoản đăng nhập bằng mã QR riêng
- Sidebar chuyển nhanh giữa các tài khoản, kéo-thả để sắp xếp
- Số tin chưa đọc trên từng tài khoản + tổng trên Dock (macOS) / thanh Taskbar (Windows)
- Thông báo hệ thống; bấm vào thông báo sẽ mở đúng tài khoản
- Tắt thông báo & âm thanh riêng cho từng tài khoản
- Đổi tên, tải lại, đăng xuất, xoá tài khoản (chuột phải vào biểu tượng tài khoản)
- Chạy ngầm ở khay hệ thống (tray) khi đóng cửa sổ
- Liên kết ngoài mở bằng trình duyệt mặc định

### Phím tắt

| Phím | Chức năng |
| --- | --- |
| `Ctrl/⌘ + N` | Thêm tài khoản |
| `Ctrl/⌘ + 1…9` | Chuyển tới tài khoản 1…9 |
| `Ctrl + Tab` / `Ctrl + Shift + Tab` | Tài khoản tiếp / trước |
| `Ctrl/⌘ + R`, `F5` | Tải lại tài khoản đang mở |
| `Ctrl/⌘ + =` / `-` / `0` | Phóng to / thu nhỏ / mặc định |

## Cài đặt

Tải bản mới nhất ở mục **Releases** của repo:

- **Windows**: `ZaloMulti-Setup-x.y.z.exe` (bộ cài) hoặc `ZaloMulti-Portable-x.y.z.exe` (chạy luôn, không cần cài).
  Windows SmartScreen có thể cảnh báo vì app chưa ký số → bấm **More info → Run anyway**.
- **macOS**: `ZaloMulti-x.y.z-mac-arm64.dmg` (chip Apple M1/M2/M3/M4) hoặc `…-mac-x64.dmg` (chip Intel).
  App chưa được Apple ký nên lần đầu mở sẽ bị chặn. Cách mở:
  - Chuột phải vào app → **Open** → **Open**, hoặc
  - Chạy trong Terminal: `xattr -cr "/Applications/Zalo Multi.app"`

## Phát triển

Yêu cầu: Node.js 20+.

```bash
npm install
npm start          # chạy app ở chế độ dev
npm run dist:win   # đóng gói Windows → dist/
npm run dist:mac   # đóng gói macOS → dist/ (phải chạy trên máy Mac)
npm run icon       # sinh lại build/icon.png
```

### Build tự động bằng GitHub Actions

Workflow [.github/workflows/build.yml](.github/workflows/build.yml) build cả macOS và Windows:

- Chạy tay: tab **Actions → Build → Run workflow**, tải file ở mục *Artifacts*.
- Phát hành: tạo tag `v1.0.0` rồi push (`git tag v1.0.0 && git push --tags`) — file cài đặt tự đính kèm vào GitHub Release.

### Cấu trúc

```
src/
  main.js           # process chính: cửa sổ, mỗi tài khoản 1 WebContentsView + session riêng
  store.js          # lưu cấu hình (danh sách tài khoản, kích thước cửa sổ)
  preload.js        # API cho sidebar
  zalo-preload.js   # chạy trong trang Zalo: bắt sự kiện bấm thông báo, tắt thông báo
  renderer/         # giao diện sidebar
build/icon.png      # icon app
scripts/gen-icon.js # script sinh icon
```

## Dữ liệu & bảo mật

- App **không** thu thập, gửi hay lưu mật khẩu. Đăng nhập hoàn toàn qua mã QR của Zalo.
- Phiên đăng nhập được lưu cục bộ trên máy:
  - Windows: `%APPDATA%\Zalo Multi`
  - macOS: `~/Library/Application Support/Zalo Multi`
- Xoá tài khoản trong app sẽ xoá luôn dữ liệu phiên của tài khoản đó.
- Repo này public: không commit file `.env`, chứng chỉ ký code (`.p12`, `.pfx`…) hay bất kỳ dữ liệu cá nhân nào. Chứng chỉ (nếu có) để trong GitHub Secrets.

## Lưu ý

Đây là dự án cá nhân, không liên quan tới VNG / Zalo. App chỉ là trình bao (wrapper) cho Zalo Web chính thức; tính năng phụ thuộc vào những gì Zalo Web hỗ trợ.

## License

MIT
