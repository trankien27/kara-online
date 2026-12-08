# Kara Online

Ứng dụng karaoke tiếng Việt dùng YouTube để tìm, duyệt và phát video ngay trong trình duyệt.

## Chạy trên máy

Yêu cầu Node.js 22 trở lên.

```powershell
npm.cmd install
npm.cmd start
```

Mở [http://localhost:3000](http://localhost:3000). Khi chưa có khóa API, trang có danh sách bài mẫu, tìm trong danh sách đó và phát từ liên kết YouTube dán vào ô tìm kiếm.

Lần đầu mở trang, chọn **TV**, **Máy tính** hoặc **Điện thoại**. Lựa chọn được lưu theo trình duyệt và có thể đổi trong **Cài đặt**. Chế độ TV ưu tiên video, còn bảng tìm bài và hàng chờ có thể mở từ trình phát.

Trong chế độ TV, dùng bốn phím mũi tên để chuyển mục, **OK** để chọn và **Quay lại** để đóng bảng đang mở. Trình phát có nút **Phát / Tạm dừng** riêng. Các nút remote hoạt động khi trình duyệt TV chuyển phím đó cho trang web.

Chạy `npm test` để kiểm tra việc hết hạn, gửi lại và đóng phiên micro, cùng chính sách bộ nhớ đệm cho tìm kiếm trên Netlify. Bộ kiểm thử dùng phản hồi mô phỏng nên không cần khóa API hay thiết bị thật.

## Bật tìm kiếm trên YouTube

1. Bật **YouTube Data API v3** trong Google Cloud và tạo khóa API theo [hướng dẫn của Google](https://developers.google.com/youtube/data/getting-started).
2. Sao chép `.env.example` thành `.env`, điền khóa vào `YOUTUBE_API_KEY` và khởi động lại app.

Máy chủ giữ khóa và gọi [YouTube Data API](https://developers.google.com/youtube/data/reference/rest/v3/search/list) để lấy video cho mục Khám phá và kết quả tìm kiếm. Trình duyệt phát qua [trình phát nhúng YouTube](https://developers.google.com/youtube/player_parameters) và có liên kết mở video trên YouTube khi cần.

## Deploy lên Netlify

Kết nối repo GitHub và chọn nhánh `main` làm nhánh production. [netlify.toml](netlify.toml) xuất bản thư mục `public` và triển khai API tìm kiếm dưới dạng Netlify Function.

Thêm biến `YOUTUBE_API_KEY` trong **Project configuration → Environment variables** trên Netlify, chọn phạm vi **Functions** nếu có, rồi chạy lại deploy. Khi chưa có biến này, bản web dùng danh sách mẫu.

Trên bản Netlify, vào **Micro điện thoại** và chọn **Quét mã QR → Tạo mã QR** hoặc **Cáp USB (Android)**. Chế độ QR dùng WebRTC để truyền âm thanh giữa hai trình duyệt. Chế độ USB dùng cầu nối trên PC.

### Dùng micro USB trên trang Netlify

1. Trên PC, cài Node.js và [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools). Thêm `platform-tools` vào `PATH` hoặc đặt `MIC_ADB_PATH` trong `.env`. Trên Android, bật gỡ lỗi USB, cắm cáp dữ liệu và xác nhận cho phép máy tính.
2. Trong thư mục Kara Online, chạy các lệnh dưới đây. Thay địa chỉ mẫu bằng địa chỉ chính xác đang mở trên trình duyệt, kể cả khi dùng tên miền riêng. Giữ cửa sổ lệnh mở trong lúc hát.

   ```powershell
   npm.cmd install
   npm.cmd run bridge -- https://ten-site.netlify.app
   ```

   Có thể lưu địa chỉ vào `MIC_WEB_ORIGIN` trong `.env` trên PC, rồi chạy `npm.cmd run bridge`.
3. Dùng Chrome trên PC để mở trang Netlify. Vào **Micro điện thoại → Cáp USB (Android)** và cho phép truy cập thiết bị cục bộ nếu Chrome hỏi. Chọn Android, bấm **Kết nối** và cấp quyền micro trên điện thoại nếu được hỏi.

Cầu nối lắng nghe trên `127.0.0.1:38766` và chỉ chấp nhận địa chỉ web đã khai báo. Âm thanh USB đi từ Android tới PC qua cáp rồi được phát ngay trong trình duyệt trên PC. Nếu Chrome đã chặn quyền truy cập cục bộ, mở cài đặt của trang để cấp lại quyền. [Quyền truy cập mạng cục bộ trên Chrome](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)

## Micro điện thoại

### Cáp USB trực tiếp cho Android

1. Cài [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) trên PC. Thêm thư mục `platform-tools` vào `PATH` hoặc đặt `MIC_ADB_PATH` trong `.env` thành đường dẫn đến `adb.exe`, rồi khởi động lại Kara Online.
2. Bật [Gỡ lỗi USB](https://developer.android.com/tools/adb#Enabling) trong Tùy chọn nhà phát triển trên Android. Mở khóa điện thoại, cắm cáp USB truyền được dữ liệu và xác nhận cho phép gỡ lỗi USB khi được hỏi.
3. Mở [Kara Online trên PC](http://localhost:3000), chọn **Micro điện thoại → Cáp USB (Android)**. Danh sách tự cập nhật khi cắm hoặc rút cáp. Chọn điện thoại rồi bấm **Kết nối**.

Kara Online mở trang micro trên Android và yêu cầu quyền thu âm nếu cần. Nếu trình duyệt chờ thao tác, bấm **Bật micro** trên điện thoại. Giữ trang đó mở khi hát. Kết nối này truyền âm thanh qua cáp bằng ADB và dùng bộ đệm USB nhỏ, không cần chia sẻ mạng, QR hay chứng chỉ cục bộ. Độ trễ thực tế phụ thuộc vào điện thoại, trình duyệt và thiết bị phát âm thanh.

Trên cùng một trình phát có thể ghép tối đa **4 micro điện thoại**. Mỗi mic có âm lượng, đồng hồ tín hiệu và nút ngắt riêng.

### Ghép nối bằng mã QR qua mạng

Chọn **Chia sẻ mạng qua USB** hoặc **Wi-Fi**. Tạo mã ghép nối, quét bằng điện thoại, sau đó bấm **Bật micro** và cấp quyền. Sau khi mic đầu tiên kết nối, chọn **Thêm micro** để tạo mã riêng cho điện thoại tiếp theo. Cách thêm mic này cũng áp dụng trên Netlify.

### Chuẩn bị mạng

- **Android qua USB**. Dùng cáp USB truyền dữ liệu, bật chia sẻ mạng qua USB trong cài đặt điểm phát sóng. Tắt Wi-Fi trên điện thoại để ưu tiên đường dây. [Hướng dẫn Android](https://support.google.com/android/answer/9059108)
- **iPhone qua USB trên Windows**. Bật Điểm truy cập cá nhân, cắm cáp dữ liệu, chọn kết nối qua USB và xác nhận tin cậy máy tính. Windows cần Apple Devices hoặc iTunes theo hướng dẫn của Apple. [Hướng dẫn Apple](https://support.apple.com/111785)
- **Wi-Fi**. Cho PC và điện thoại vào cùng mạng Wi-Fi.

Chạy `ipconfig` trên PC để lấy IPv4 của từng bộ điều hợp. Chế độ USB cần IPv4 của bộ điều hợp do chia sẻ mạng qua cáp tạo ra trên PC. Chế độ Wi-Fi cần IPv4 của bộ điều hợp Wi-Fi trên PC. Nếu bật cả hai, dùng hai địa chỉ IPv4 khác nhau. Khi ghép nối thất bại, kiểm tra điện thoại truy cập được địa chỉ đó qua cổng HTTPS đã cấu hình.

### HTTPS cho trang micro

Trình duyệt trên điện thoại cần kết nối HTTPS đáng tin cậy để cấp quyền micro. [Điều kiện của getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

Có thể tạo chứng chỉ cục bộ bằng [mkcert](https://github.com/FiloSottile/mkcert). Ví dụ dưới đây dùng hai IPv4 minh họa, hãy thay bằng địa chỉ lấy từ `ipconfig` và bỏ địa chỉ của chế độ bạn chưa dùng.

```powershell
New-Item -ItemType Directory -Path .mic-tls -Force
mkcert -cert-file .mic-tls/phone.pem -key-file .mic-tls/phone-key.pem 192.168.42.120 192.168.1.20
mkcert -CAROOT
```

Cài và tin cậy **chứng chỉ CA công khai** `rootCA.pem` của mkcert trên điện thoại. Trên iPhone, bật tin cậy hoàn toàn cho CA sau khi cài hồ sơ. Giữ các tệp khóa riêng trên PC. [Tin cậy chứng chỉ cài thủ công trên iPhone](https://support.apple.com/102390)

Thêm các dòng tương ứng vào `.env` rồi khởi động lại app. Giữ giá trị `YOUTUBE_API_KEY` đang có.

```dotenv
MIC_PORT=3443
MIC_USB_ORIGIN=https://192.168.42.120:3443
MIC_WIFI_ORIGIN=https://192.168.1.20:3443
MIC_TLS_CERT=.mic-tls/phone.pem
MIC_TLS_KEY=.mic-tls/phone-key.pem
```

Trang điều khiển PC vẫn ở [http://localhost:3000](http://localhost:3000). Trang ghép nối và âm thanh từ điện thoại dùng cổng HTTPS riêng. Mã ghép nối chờ tối đa 5 phút. Âm thanh mono được chuyển trực tiếp về máy tính theo từng gói ngắn qua WebSocket, với bộ đệm phát nhỏ hơn ở chế độ USB. Tổng độ trễ còn phụ thuộc vào trình duyệt, điện thoại và loa. Dùng loa có dây nếu muốn giảm thêm độ trễ ở đầu phát.
