# Rót Lời

**Đang dùng Charlie Vietsub?** Nếu bộ cập nhật cũ không nhận tên Rót Lời, chạy lại bộ cài mới tại vị trí cũ, rồi bấm **Tải lại** trên thẻ tiện ích hiện có. Giữ nguyên thư mục và không gỡ tiện ích.

![Rót Lời](icons/icon.png)

<div align="center">
  <img src="icons/icon.png" alt="Biểu tượng tiện ích" width="100"/>
</div>

Tiện ích trình duyệt (Manifest V3, nhân Chromium) dịch phụ đề video sang tiếng Việt bằng Gemini và
lồng tiếng Việt bằng giọng VieNeu chạy ngay trên máy. Dùng tốt nhất trên **YouTube** và **Coursera**;
các trang video khác có phụ đề dạng text track cũng dịch được khi bạn bấm Dịch.

Chạy trên Chrome, Cốc Cốc, Edge, Brave, Opera, Vivaldi, Arc và Chromium. Không chạy trên Firefox và
Safari. Không có bước build, không có thư viện ngoài: mã nguồn trong thư mục này chính là tiện ích.

## Tải Rót Lời kèm giọng đọc

**[Tải Charlie-Vietsub.zip](https://github.com/mrthanhduy2000/Charlie-Vietsub/releases/latest/download/Charlie-Vietsub.zip)** gồm tiện ích, bộ chạy VieNeu đã tối ưu, 25 giọng và các tệp mô hình đã kiểm tra. Gói này dành cho Mac chip Apple và Windows 10/11 x64. Lần đầu cần mạng để cài thư viện.

1. Giải nén toàn bộ tệp ZIP. Trên Mac, mở `Cai-Charlie.command`. Trên Windows, mở `Cai-Charlie.cmd`.
2. Làm theo trang hướng dẫn tự mở. Trong Chrome, vào `chrome://extensions`, bật **Chế độ dành cho nhà phát triển**, chọn **Tải tiện ích đã giải nén** rồi chọn thư mục **DichPhuDe** mà bộ cài vừa tạo.
3. Muốn kiểm tra giọng, mở [trạng thái giọng](http://127.0.0.1:8000/health) bằng cách dán địa chỉ vào thanh trình duyệt. Khi thấy `"charlie_voice":"optimized-v1"`, bạn đang dùng bộ chạy của Rót Lời. Thử nghe một câu ở **Cài đặt → Lồng tiếng**.

Nếu đã cài Rót Lời bằng bộ cài, hãy giữ nguyên thư mục và bấm **Tải lại** trên thẻ tiện ích sau khi cập nhật. Nếu đã tự cài một bộ VieNeu khác, giữ nguyên thư mục đó và kiểm tra nguồn trước khi chuyển bản. Bộ cài không ghi đè dự án riêng.

**Nhờ AI cài giúp** có thể gửi đoạn sau.

> Cài Rót Lời từ https://github.com/mrthanhduy2000/Charlie-Vietsub bằng gói Charlie-Vietsub.zip đầy đủ hoặc lệnh chính thức ở nhánh share. Dùng bản VieNeu tối ưu đi kèm. Không clone VieNeu riêng và không cài gói vieneu từ PyPI. Giữ cài đặt hiện có. Kiểm tra phiên bản tiện ích, trường charlie_voice ở /health trên máy hỗ trợ và thử tạo một câu tiếng Việt trước khi báo kết quả.

## Tính năng

### Phụ đề
- Dịch bằng Gemini, tự dò model mà khóa API của bạn dùng được (mặc định "Tự động"); Khi cần dịch miễn phí, tiện ích dùng Google Dịch rồi đến MyMemory nếu Google không phản hồi.
- Dịch theo ngữ cảnh: gửi kèm câu trước, bản dịch trước, tiêu đề và mô tả video, nhắc lại chủ thể
  được nêu từ xa, để đại từ và thuật ngữ nhất quán trong cả bài.
- Từ điển thuật ngữ và tên riêng hàng chục nghìn mục (số mục từng bản: xem `docs/CHANGELOG.md`): tên sản phẩm,
  viết tắt được giữ nguyên. Hơn 12.700 cụm có sẵn cách dịch tiếng Việt. Tự thêm từ giữ nguyên hoặc quy tắc
  `từ => bản dịch` riêng trong Cài đặt.
- Ngắt dòng và phân đoạn theo tiếng Việt, không vắt câu ngang dòng.
- Hiển thị song ngữ hoặc chỉ tiếng Việt; chỉnh vị trí, kiểu chữ, nền trong Cài đặt, cỡ chữ ngay trên video.
- Bản chép lời cho phép tìm câu, tua theo lời, chép câu song ngữ, tra thuật ngữ và xuất tệp `.srt`.
- Video đã có phụ đề tiếng Việt thì dùng luôn, không tốn phí (tắt được trong Cài đặt).

### Lồng tiếng Việt
- Giọng [VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS) chạy trên máy: miễn phí, 25 giọng theo
  vùng miền, mặc định Mỹ Duyên.
- Khớp nhịp theo mốc thời gian phụ đề bằng tốc độ đọc và khoảng nghỉ. **Không bao giờ lược bớt lời**:
  người nói nhanh thì giọng đọc nhanh hơn (có giới hạn tốc độ tối đa), chứ không cắt nội dung.
- **Mỗi người nói một giọng (tự bật từ 2.5.2).** Video có nhiều người nói (tối đa 8 giọng) thì mỗi người một giọng;
  người nói nhiều nhất dùng giọng chính. Video chỉ một người nói giữ một giọng, kể cả khi phụ đề tự
  động đánh dấu nhầm quanh đoạn nhạc hay câu trích lời. Tiện ích dựa vào:
  - tên người nói trong phụ đề (`TÊN:`), nếu có;
  - nếu không có tên và có khóa Gemini (YouTube): Gemini đọc lời gốc một lần cho mỗi video để biết ai
    nói câu nào, nam hay nữ; giọng được chọn hợp giới tính. Ước tính vài chục đồng cho video 10 phút,
    xem lại không tốn thêm. Kết quả Gemini không chắc chắn thì bỏ qua;
  - còn lại: dấu đổi người nói `>>` trong phụ đề, chỉ khi chúng thật sự tạo thành hội thoại.
  Chọn "Một giọng cho cả video" trong Cài đặt > Lồng tiếng nếu không muốn.
- Ngắt nghỉ theo cấu trúc câu, đọc số và ký hiệu kiểu Việt, đọc đúng tên riêng, thương hiệu, viết tắt
  tiếng Anh.
- Tự hạ tiếng gốc khi giọng Việt đang đọc; không chồng lên bản lồng tiếng AI tiếng Việt của YouTube.
- Audio đã tạo được lưu lại; xem lại video không phải tạo lại.

### Chi phí và tiện dụng
- Ước tính chi phí Gemini, đặt ngân sách theo ngày và theo video; xem chi phí hôm nay trong bảng điều
  khiển. Có thể chọn dừng gọi Gemini khi chạm ngưỡng ước tính.
- Chế độ sử dụng: Cao cấp, Cân bằng (khuyên dùng), Tiết kiệm, Chỉ phụ đề.
- Tự đặt phím tắt trong Cài đặt để bật phụ đề, lồng tiếng hoặc mở bảng điều khiển. Ban đầu chưa gán phím.
- Giao diện Sáng / Tối, sao lưu và khôi phục cài đặt, mục Lịch sử phiên bản trong Cài đặt.
- Lần cài đầu tiên, trang Cài đặt tự mở với phần chào mừng: chỗ dán khóa Gemini, trạng thái giọng
  VieNeu, cách ghim tiện ích và phím tắt.

## Tài liệu

- [Hướng dẫn sử dụng](docs/HUONG-DAN.md): cài đặt, lấy khóa Gemini, dịch phụ đề, lồng tiếng, Coursera, chi phí, xử lý sự cố, câu hỏi thường gặp.
- [Lịch sử thay đổi](docs/CHANGELOG.md): các bản đã làm gì, gom theo giai đoạn.

## Cài đặt

### Cách 1: một lệnh (khuyên dùng)

Cài cả tiện ích lẫn giọng VieNeu, cho VieNeu tự chạy cùng máy và tự cập nhật. Chi tiết, bảng lỗi, cách
gỡ: [hướng dẫn bộ cài](https://github.com/mrthanhduy2000/Charlie-Vietsub/tree/share).

**Mac** (Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/mrthanhduy2000/Charlie-Vietsub/share/install-mac.sh | bash
```

**Windows** (Windows PowerShell):

```powershell
irm https://raw.githubusercontent.com/mrthanhduy2000/Charlie-Vietsub/share/install-windows.ps1 | iex
```

Xong, một trang hướng dẫn tự mở trong trình duyệt nhân Chromium của bạn, chỉ đúng địa chỉ và tên nút
của trình đó. Trình duyệt không cho chương trình nào tự bật một tiện ích không qua cửa hàng, nên bước
bật tiện ích (chế độ nhà phát triển, Tải tiện ích đã giải nén) vẫn làm tay một lần.

### Cách 2: từ mã nguồn

1. Tải mã nguồn:
   ```bash
   git clone https://github.com/mrthanhduy2000/Charlie-Vietsub.git
   ```
2. Mở trang tiện ích của trình duyệt (`chrome://extensions`; Edge `edge://extensions`, Brave
   `brave://extensions`, Opera `opera://extensions`, Vivaldi `vivaldi://extensions`), bật **Chế độ
   dành cho nhà phát triển** (Developer mode).
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked) và chọn thư mục vừa tải.
4. Trang Cài đặt tự mở: dán khóa Gemini API (lấy tại
   [Google AI Studio](https://aistudio.google.com/apikey)). Để model là "Tự động".

### Cập nhật bản mới (cách 2)

```bash
git pull
```

Rồi bấm nút **Tải lại** (biểu tượng mũi tên vòng) của tiện ích tại trang tiện ích, và tải lại trang
video đang mở. **Đừng gỡ tiện ích rồi cài lại**: trình duyệt sẽ xóa kho cài đặt, mất khóa API và toàn
bộ cài đặt lồng tiếng.

### Bật giọng VieNeu bằng tay (cách 2)

Khi chỉ nạp thư mục mã nguồn, trình duyệt chạy phần phụ đề. Để có cả lồng tiếng trên máy mới, dùng gói đầy đủ hoặc lệnh cài ở cách 1. Nếu đã nạp tiện ích thủ công, giữ nguyên thư mục để tránh tạo thêm bản trong trình duyệt. Người phát triển có thể chạy riêng thành phần giọng từ chính mã nguồn Rót Lời.

Ví dụ trên Mac chip Apple đã có Python 3.9 trở lên và `uv`, chạy ở thư mục mã nguồn khi chưa có dịch vụ khác tại cổng 8000. Các lệnh tạo thư mục mới và dừng nếu đường dẫn đã có dữ liệu.

```bash
(
  set -e
  voice="$HOME/VieNeu-TTS"
  mkdir "$voice"
  python3 tools/charlie-bundle.py runtime "$voice/vieneu-runtime.zip"
  ditto -x -k "$voice/vieneu-runtime.zip" "$voice"
  (cd "$voice" && uv sync --frozen)
  "$voice/.venv/bin/python" tools/vieneu-pin.py --install --vieneu "$voice"
  VIENEU_HOME="$voice" ./VieNeu-TTS/cst-start.command
)
```

Giọng chạy ngoài trình duyệt, chỉ nhận yêu cầu nội bộ. Mac chip Apple sẽ nạp mô hình khi cần và tự giải phóng RAM sau thời gian nghỉ. Windows x64 nạp mô hình khi khởi động. Cả hai dùng cùng bộ 25 giọng FP32, trì hoãn tải các thành phần phụ đến khi cần và dọn luồng cũ khi tua. Dữ liệu giọng có trong gói đầy đủ hoặc được tải theo `tools/share/vieneu-model.json` và kiểm tra SHA-256.

## Sử dụng

1. Mở video YouTube, bài giảng Coursera hoặc trang video khác.
2. Bấm nút của tiện ích trên thanh điều khiển video (YouTube, Coursera) hoặc bấm **Dịch** trong bảng
   điều khiển (biểu tượng tiện ích trên thanh công cụ).
3. Mở thực đơn trên video để bật lồng tiếng, chỉnh cỡ chữ, âm lượng, mở bản chép lời.
4. Trên nhãn lồng tiếng, "Lồng tiếng: 3 giọng theo người nói" nghĩa là tiện ích đã nhận ra 3 người nói.

## Khi gặp lỗi

Bảng đầy đủ hơn: [Hướng dẫn sử dụng, mục Xử lý sự cố](docs/HUONG-DAN.md#8-xử-lý-sự-cố).

| Hiện tượng | Cách xử lý |
|---|---|
| Có phụ đề nhưng không có giọng | `curl 127.0.0.1:8000/health`. Không trả lời thì khởi động VieNeu (Cài đặt > Lồng tiếng chỉ đúng lệnh cho máy bạn) |
| YouTube báo không đọc được nội dung phụ đề | Tải lại trang video; vẫn lỗi thì xem `docs/DANGER.md` §pot |
| Giọng thứ hai chen vào video chỉ có một người | Ghi lại đường dẫn video để sửa quy tắc. Tạm thời: Cài đặt > Lồng tiếng > Giọng theo người nói > Một giọng cho cả video |
| Model Gemini báo 404 | Để model là "Tự động": khóa mới không gọi được một số model cũ, tiện ích tự dò model gọi được |
| Sau khi sửa mã, trang video chạy bản cũ | Bấm Tải lại ở trang tiện ích rồi tải lại trang video |

## Quyền riêng tư

- Lời phụ đề được gửi tới Gemini (Google) bằng khóa của bạn, hoặc tới Google Dịch khi tắt AI hay
  Gemini lỗi. MyMemory có thể nhận những câu Google Dịch không dịch được. Khi bật "Dùng Gemini nhận ra ai đang nói", lời gốc của video YouTube được gửi thêm một
  lần cho việc đó. Gemini có thể nhận tiêu đề và gợi ý thuật ngữ. Chế độ đọc chữ trên hình gửi vùng ảnh chứa phụ đề.
- Giọng đọc chạy hoàn toàn trên máy; máy chủ VieNeu chỉ mở ở `127.0.0.1:8000`.
- Khóa Gemini nằm trong cài đặt có thể đồng bộ qua Chrome. Bản sao lưu mặc định bỏ qua khóa. Nếu chủ động kèm khóa, hãy bảo mật tệp vì khóa được ghi dưới dạng văn bản.

## Giới hạn đã biết

- Trang video khác YouTube và Coursera: chỉ dịch được khi trình phát có phụ đề dạng text track, và phải
  bấm Dịch mỗi lần mở trang. Chưa hỗ trợ trình phát nằm trong khung nhúng từ tên miền khác (video Vimeo
  nhúng, edX) và trang tự vẽ phụ đề không qua text track (Udemy).
- Lồng tiếng cần máy chủ VieNeu đang chạy trên cùng máy.
- Nhận ra người nói dựa trên chữ của phụ đề (tên, dấu `>>`, hoặc Gemini đọc lời), không nghe giọng thật.
  Một lượt đổi người mà phụ đề không đánh dấu và Gemini không nhận ra thì vẫn đọc bằng giọng trước.
- Trong hội thoại nói qua lại rất nhanh, mỗi lượt là một câu đọc riêng nên giọng bắt đầu trễ hơn một
  chút so với đọc một giọng (đo trên video nhanh nhất: trễ trung vị 0,85 lên 1,18 giây). Không câu
  nào bị bỏ.
- Không có trên Chrome Web Store: bật tiện ích cần chế độ nhà phát triển.

## Developer release workflow

Run `node tools/local-build.js install` once per checkout. Follow `AGENTS.md` and
`docs/changes/README.md`. For runtime changes add a note under `docs/changes/`.
On `main`, collect the pending notes before the final tests.

```bash
node tools/release-changes.js --apply
npm test
npm run compare
node tools/regress.js
```

After committing the release, run `node tools/local-build.js verify` and push to
`origin/main`. Reload the existing unpacked extension in place.

### Phát triển giọng đọc cùng Rót Lời

Sửa mã giọng trong [VieNeu-TTS](VieNeu-TTS/), cùng kho với tiện ích. Mã máy chủ nằm ở
`apps/openai_speech.py` và `apps/idle_worker.py`. Bộ đọc và xử lý văn bản nằm ở
`src/vieneu` và `src/vieneu_utils`. Các mô-đun Python mới trong hai thư mục này được đưa vào gói tự động.

Mô hình đang phân phối dùng trọng số gốc của VieNeu Turbo và MOSS, với 25 giọng có sẵn.
Rót Lời tích hợp mã tối ưu bộ nhớ, phát âm, tốc độ đọc và ngắt nghỉ. Bộ cài đầy đủ có
16 tệp mô hình, gồm `speaker_encoder.onnx` để xử lý giọng mẫu ngoại tuyến.
Trên Mac Apple Silicon từ macOS 14, chạy `vieneu/Tiet-kiem-RAM.command` trong ZIP để bật
hoặc tắt thử nghiệm chia sẻ bộ nhớ FP32. Thay đổi có hiệu lực khi dịch vụ khởi động lại.
Chế độ này mặc định tắt vì một số câu dài có thể đọc chậm hơn.

Khi đẩy thay đổi lên `main`, [quy trình phát hành](https://github.com/mrthanhduy2000/Charlie-Vietsub/actions/workflows/release.yml)
so sánh bộ cài với bản đã phát hành. Nếu bộ cài thay đổi, quy trình tự tăng phiên bản khi cần,
chạy kiểm thử rồi phát hành ZIP và cập nhật nhánh `share`. Chỉ sửa tài liệu nội bộ hoặc mã huấn luyện sẽ không làm thay đổi bộ cài.
Bản cài tự động trên Mac chip Apple và Windows x64 nhận cả mô hình giọng và thư viện Python.
Khi trình duyệt đã đóng, Rót Lời chuẩn bị bản mới ở thư mục riêng, kiểm tra các tệp và thử tạo
âm thanh. Nếu đạt, dịch vụ giọng tự chuyển bản khi rảnh. Nếu không đạt, máy tiếp tục dùng bản cũ và
thử lại sau. Người dùng không phải cài lại. Cần mạng và đủ chỗ trống để giữ cả hai bản trong lúc nâng cấp.

Khi phát hành mô hình tự huấn luyện, hãy dùng [công cụ xuất bản của Rót Lời](tools/voice-model-release.py)
với các tệp ONNX tương thích đã chọn. Xem [hướng dẫn phát hành giọng](docs/VOICE-RELEASE.md).
Bản ghi âm, dữ liệu huấn luyện và các bước lưu tạm trong lúc train không tự động được đưa lên GitHub.

- `manifest.json` giữ số phiên bản thật.
- `CLAUDE.md` là quy tắc làm việc; `docs/` mô tả kiến trúc: `MAP.md` (từng tệp làm gì), `SUBTITLE.md`
  (luồng phụ đề, thông điệp, khóa lưu trữ), `DUBBING.md` (lồng tiếng, người nói, đồng bộ), `DANGER.md`
  (chỗ dễ vỡ), `TESTING.md` (kiểm thử), `BACKLOG.md` (lỗi đã biết), `HANDOFF.md` (bàn giao phiên trước).
- Lịch sử thay đổi đầy đủ nằm ở `version-history.js`, hiển thị trong Cài đặt > Lịch sử phiên bản.
