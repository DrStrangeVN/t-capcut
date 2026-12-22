# T-CapCut 12.1.0 trên macOS Apple Silicon

Bản nâng cấp từ `049e4c9`. Trọng tâm là giảm số thao tác từ lúc chọn mẫu đến khi có timeline chỉnh được.

## Cách sử dụng

1. Từ khung phát trống, bấm **Khám phá mẫu**. Khi đang dựng, vào **Mẫu** rồi **Mở Kho Mẫu**.
2. Gõ có dấu hoặc không dấu, ví dụ `doi goc phong`. Kết hợp số cảnh, thời lượng, tỷ lệ, yêu thích và lượng ảnh/video sẵn có. Bấm **Theo mẫu CapCut** để lọc bốn mẫu đối chiếu bên dưới.
3. Bấm ảnh để xem, dùng ← và → duyệt kết quả đã lọc hoặc bấm từng dòng cảnh để tua. Bấm **Dùng mẫu** trên thẻ để đi thẳng tới bước thay clip.
4. Chọn một ô rồi nhập nhiều tệp. Tệp đầu thay ô đang chọn. Các tệp sau điền vào ô trống, vòng về đầu dải cảnh và giữ nguyên những ô khác đã gán. Tệp dư vẫn có trong thư viện. Có thể kéo đổi cảnh hoặc dùng ⌥ ← và ⌥ → khi ô có tiêu điểm.
5. Chọn **Chữ** để đổi nội dung hoặc áp dụng 22 kiểu nhanh. Trong **Tùy Chỉnh**, đặt tỷ lệ, tốc độ, LUT, âm lượng, âm gốc và lưu mẫu. Trong trình thay cảnh, muốn xuất khi còn ô trống phải chọn dùng ảnh mẫu. Nút dựng demo riêng và chế độ tự điền vẫn có sẵn.
6. Tại **Mẫu Của Tôi**, xuất và nhập tệp `.tcapcut-template` để dùng lại cấu trúc, chữ và thiết lập. Tệp không đóng gói video cá nhân. Định dạng dự án `.tcapcut-tpl` cũ vẫn ở tab Nhập mẫu.

## Kết quả so với 12.0.0

| Hạng mục | Trước | 12.1.0 |
| --- | ---: | ---: |
| Mẫu video có MP4 và WebP | 48 | 76 |
| Preset chữ | 334 | 356 |
| Tổng số preset theo manifest | 1.562 | 1.612 |
| Công cụ MCP | 93 | 93 |

Thư viện lưu mẫu trong SQLite của Studio, độc lập với cổng loopback. Khi mở kho, Studio đọc thêm các mẫu hợp lệ trong localStorage của origin hiện tại. Mẫu từng lưu ở origin khác cần mở ở origin cũ để lấy lại. Tệp nhập tối đa 128 KiB, kho SQLite tối đa 250 mẫu. Bộ sưu tập dự án đầy đủ ở thanh bên được giữ riêng.

## Nguồn và mức độ tương thích

REA xác nhận hai tệp thực thi Mach-O arm64 của CapCut 9.9.0 và FocoCut 0.5.4. Phân tích sâu qua nhà cung cấp của REA không khả dụng. Đối chiếu thêm tệp bản dịch tiếng Việt, video_template_ratio.json của CapCut và chuỗi builtin.textstyle trong tệp thực thi FocoCut gắn chỉ đọc. Cache templateDraft của CapCut trên máy trống. 22 kiểu chữ được dựng lại bằng tham số T-CapCut theo nhóm nền, màu, phát sáng, viền, bóng. Màu và kiểu thể hiện là lựa chọn của bản này.

Trong 28 mẫu mới, 24 mẫu được biên soạn từ thư viện ảnh và nhạc sẵn có. Bốn mẫu dưới đây sử dụng số cảnh, tỷ lệ và tổng thời lượng lấy trực tiếp từ trang công khai theo đúng templateId. Các cảnh, điểm cắt, chữ, nhạc và hiệu ứng do T-CapCut xây dựng. Mỗi mẫu có video xem trước ngoại tuyến.

| Mẫu T-CapCut | Nguồn CapCut | Số cảnh | Tỷ lệ | Thời lượng |
| --- | --- | ---: | --- | ---: |
| Trước và sau | [Before and after](https://www.capcut.com/template-detail/before-and-after/7518540216261496125) | 2 | 9:16 | 9,306 s |
| Giờ cà phê | [Time for a coffee](https://www.capcut.com/template-detail/Time-for-a-coffee/7669459642325486849) | 4 | 9:16 | 8,616 s |
| Nhớ chuyến đi | [Travel memories](https://www.capcut.com/template-detail/Travel-memories/7665856461121064193) | 6 | 9:16 | 18,518 s |
| Mở đầu nhật ký | [Daily vlog intro](https://www.capcut.com/template-detail/Daily-vlog-intro/7692083861668269313) | 4 | 9:16 | 5,900 s |

Nhập link bất kỳ dùng dữ liệu công khai của trang chi tiết trực tiếp, chia đều cảnh và chọn hiệu ứng nội bộ. Không theo link chuyển hướng. Trang không có đủ thông số, quá 100 cảnh hoặc hơn 10 phút sẽ báo lỗi. Link thử đầu tiên trước đây đọc nhầm tiêu đề của mẫu gợi ý, 4 cảnh và 4 giây. Đã xác nhận cả bốn link trên trả về đúng thông số sau khi sửa.

Luồng chọn mẫu và thay hàng loạt tham khảo [CapCut](https://www.capcut.com/resource/capcut-template-videos). Gợi ý từng cảnh và đổi vị trí dựa trên [storyboard của iMovie](https://support.apple.com/en-mide/guide/imovie-iphone/knac1347ab96/ios). Khả năng lưu và thay lại nội dung tham khảo [Filmora](https://filmora.wondershare.com/filmora-11-user-guide-for-windows.pdf#page=42).

## Kiểm tra và giới hạn

- Thư viện, bộ lọc, điều hướng, thay hai ảnh, lưu kiểu chữ và tốc độ, xuất rồi nhập lại tệp, mở timeline đã chạy trên Chrome và WebKit qua Playwright. Chrome xuất thử video dọc 360 × 640, H.264/AAC. Video giới thiệu dùng cảnh có chuyển động dựng trước, còn ô demo trong trình chỉnh sửa dùng ảnh tĩnh. Hai chế độ có thể khác chuyển động.
- Đã giới hạn nhạc và hiệu ứng theo khung hình cuối, loại bỏ phần dư 0,25 giây của mẫu Mở màn livestream. Render đồng thời dùng thư mục Chrome riêng theo tác vụ. Phiên chạy lại ba mẫu song song hoàn tất cả ba.
- Kết quả quét super-sec ghi nhận 0 cảnh báo trên 231 tệp với 18 quy tắc sau khi chuyển QR nội tuyến sang ảnh. Không suy rộng thành kiểm toán bảo mật toàn diện.
- Chưa đo xuất 4K, chưa kiểm tra hộp thoại lưu native bằng tay. Swift Vision còn cảnh báo API AVFoundation cũ. Thử nghiệm dùng cơ sở dữ liệu riêng. Bản cài hiện tại và LaunchAgent không bị thay thế.

## Lệnh kiểm tra

```sh
pnpm -r build
node scripts/export-catalog-manifest.mjs
TCAPCUT_SKIP_RUNTIME_FILE=1 pnpm -r test
(cd native/tcapcut-engine-rs && cargo test && cargo clippy --all-targets)
node scripts/verify-template-previews.mjs
node scripts/smoke-template-studio.cjs
WK=1 node scripts/smoke-template-studio.cjs
bash scripts/build-app.sh
```

Hai lệnh smoke dùng Playwright, Google Chrome và WebKit. Có thể đặt PLAYWRIGHT_PATH thành đường dẫn module Playwright và WEBKIT_PATH thành đường dẫn pw_run.sh nếu máy có nhiều phiên bản.

### Biên bản bản dựng

- 54 kiểm thử TypeScript và 10 kiểm thử Rust đạt, Clippy hoàn thành. Đã giải mã toàn bộ 76 MP4 bằng FFmpeg và kiểm tra 76 poster. Đã đối chiếu thời lượng với danh sách cảnh cho 28 mẫu mới.
- Đã gắn DMG ở chế độ chỉ đọc, kiểm tra chữ ký ad hoc, chạy Node đóng gói từ ảnh đĩa với SQLite tạm. Cả 76 poster và 76 MP4 đều trả HEAD 200. Tất cả MP4 trả đúng 128 byte cho yêu cầu Range 0–127 với HTTP 206.
- Các ảnh chụp, đầu ra kiểm thử và bản xuất thử nằm trong `dist/QA-12.1.0/`. Bản cài `dist/T-CapCut-12.1.0-arm64.dmg` đã qua hdiutil verify và SHA-256. Chưa ký Developer ID hoặc notarize.

SHA-256 của DMG đã kiểm tra là `22432297867d79658852a066349a5ba4f5e1e5e6838f15f08c7f7c6fc98dc86b`.
