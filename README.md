# Con Cat Edit Video

Công cụ dựng video chạy trên máy: viết kịch bản bằng AI theo skill, chuyển thành giọng đọc tiếng Việt (tự cài sẵn trong tool), dựng và xuất video.

> Xem **[LICENSE.md](LICENSE.md)**: mã nguồn công khai để cài đặt và tự kiểm tra, không phải để sao chép, phân phối lại hay đưa vào công cụ khác.

## Cài đặt lần đầu (người dùng cộng đồng)

1. Trên trang GitHub của repo: nút xanh **Code → Download ZIP**, giải nén ra một thư mục.
2. Máy chưa có **Node.js** hoặc **FFmpeg** thì `Chay Tool.bat` sẽ hỏi, bấm `Y` là cài luôn (qua `winget`). Máy không có `winget` thì tự cài [Node.js](https://nodejs.org) bản LTS và [FFmpeg](https://www.gyan.dev/ffmpeg/builds/) (thêm thư mục `bin` vào biến môi trường `PATH`).
3. Chạy `Chay Tool.bat` một lần để kiểm tra mở được. Lần chạy đầu này, phần mềm tự tạo sẵn shortcut **Con Cat Edit Video** ngoài Desktop, các lần sau chỉ cần bấm đúp shortcut đó.
4. Phần mềm hiện khung **Kích hoạt phần mềm** với một mã máy. Gửi mã đó cho người đã chia sẻ phần mềm để xin khóa kích hoạt, dán khóa vào rồi bấm *Kích hoạt*. Mỗi khóa chỉ dùng được trên một máy.
5. Chưa có khóa vẫn bấm được *Kiểm tra bản cập nhật* ở khung đó để lấy bản mới nhất trước.

## Mở tool

Bấm đúp biểu tượng **Con Cat Edit Video** ngoài Desktop (hoặc `Chay Tool.bat` nếu muốn thấy cửa sổ dòng lệnh). Giao diện mở trong một cửa sổ riêng của Edge. Đóng cửa sổ đó thì vài giây sau ứng dụng tắt hẳn; nếu đang xuất hoặc đang xử lý video, nó làm xong rồi mới tắt.

Shortcut trỏ vào `launch.vbs`; nếu chuyển thư mục tool sang chỗ khác thì cần tạo lại shortcut. Lỗi khởi động được ghi ở `data/app.log`.

Cần Node.js và FFmpeg; thiếu thì phần mềm mở cửa sổ dòng lệnh để hỏi cài.

## Thiết lập lần đầu (nút ⚙ Cài đặt)

**AI viết kịch bản**, chọn một trong ba:

- **DeepSeek:** dán API key rồi bấm *Kiểm tra key* (tool tự lấy danh sách model).
- **Claude CLI / Codex CLI:** bấm *Đăng nhập* (nếu máy chưa cài, tool hỏi để cài bằng npm rồi mở đăng nhập luôn), sau đó bấm *Kết nối CLI*.

**Giọng nói:** mặc định không cần cài gì — nếu trang chính hiện banner "⚠ Chưa có giọng đọc tiếng Việt nào", bấm **🎙️ Cài giọng đọc** (chạy một lần, cần Internet, tự tải một bản Python gọn và gói giọng đọc, không đụng tới Python/app nào khác trên máy). Xong là có ngay các giọng Việt (Adam, Adam bựa...) để dùng, không cần mở thêm app nào.

Muốn thêm giọng khác (tiếng Anh, giọng nhân bản qua VoiceStudio...): cài VoiceStudio từ <https://github.com/debpalash/VoiceStudio/releases/latest> (tùy chọn, cần khoảng 10 GB ổ đĩa), mở app VoiceStudio, rồi vào ⚙ Cài đặt bấm *Kiểm tra kết nối*. Trước lần đọc đầu tiên bằng VoiceStudio, mở app đó → **Model Catalogue**, đọc và chấp nhận giấy phép của `k2-fsa/OmniVoice` và `eustlb/higgs-audio-v2-tokenizer`.

### Danh sách giọng

- **Adam** (được chọn mặc định) và **Adam bựa** đứng đầu, tiếp theo là các giọng Việt khác. Đây là giọng **VieNeu-TTS**, chạy bằng bản Python tool tự cài (nút "Cài giọng đọc" ở banner). Không cần mở VoiceStudio.
- **Giọng đã lưu trong VoiceStudio**: giọng bạn tự tạo hoặc lưu bên app VoiceStudio (bấm ⟳ để tải lại). Chỉ có khi đã cài VoiceStudio.
- **Mẫu VoiceStudio**: các giọng nổi bật của VoiceStudio, không mẫu nào thu bằng tiếng Việt. Lần đầu dùng một mẫu sẽ lâu hơn vì phải tạo giọng, và mẫu đó được lưu thành một hồ sơ trong VoiceStudio.

> Lưu ý bản quyền: nếu dùng thêm giọng của VoiceStudio, theo README của VoiceStudio thì model giọng mặc định (OmniVoice) chỉ được dùng **phi thương mại** (CC-BY-NC). Nếu video dùng để kiếm tiền, hãy chọn engine có giấy phép phù hợp.

### Đọc nội dung dán vào

Tab **Giọng nói**: chọn giọng (giọng **Adam mẫu** lấy từ video là giọng Adam thứ ba, sau *Adam* và *Adam bựa*; giọng của bạn đặt tên bắt đầu bằng "Adam" đều xếp ở đó), dán chữ vào ô *Nội dung cần đọc*, bấm *Tạo giọng*, nghe thử, ưng thì *Thêm giọng & phụ đề vào timeline*. Ở tab *Kịch bản AI*, nút *Chuyển sang giọng nói* đưa kịch bản vào ô này.

Giọng nghỉ theo dấu câu: dấu phẩy 0,25 giây, `;` `:` 0,35 giây, dấu chấm / hỏi / than 0,5 giây, xuống dòng 0,65 giây. Phụ đề ngắt dòng theo các chỗ nghỉ đó. Muốn thêm giọng khác: mục *Thêm giọng từ file ghi âm / video khác* (lấy 8 giây đầu; chỉ dùng giọng bạn được phép dùng).
### Kiểu phụ đề

Mục *Kiểu phụ đề và xem trước* ở tab **Giọng nói**: chọn font (hoặc tải font), cỡ, màu chữ, viền, nền, bóng, kiểu chạy theo giọng, hiệu ứng xuất hiện, vị trí dọc và số chữ mỗi dòng. Ô *Kiểu chạy theo giọng* và *Hiệu ứng lúc xuất hiện* xổ ra danh sách, mỗi dòng diễn đúng kiểu của nó. Trên khung xem trước, kéo chữ để dời chỗ, kéo 4 chấm ở góc hoặc lăn chuột để phóng to, thu nhỏ. Khung xem trước đổi ngay; khi nghe bản giọng nháp, nó chạy đúng phụ đề theo giọng. Kiểu này được nhớ lại và dùng cho cả phụ đề tạo từ video. Nút *Thêm phụ đề kiểu này vào timeline* tạo phụ đề từ ô *Nội dung phụ đề muốn thêm* (để trống thì lấy nội dung cần đọc), dùng được cả khi timeline chưa có gì; đã có phụ đề thì phần mới sang một hàng phụ đề khác và được đặt cao hơn nếu trùng chỗ. Nội dung đã có giọng trên timeline thì phụ đề khớp theo giọng đó. Hàng phụ đề thêm bớt bằng nút + và × (tối đa 8). Nút *Áp dụng cho phụ đề đang có* đổi kiểu toàn bộ các hàng phụ đề. Chọn nhiều phụ đề (bấm tên hàng, kéo khung hoặc Shift + bấm) rồi kéo chữ trên khung video để dời cả nhóm, kéo 4 góc hoặc lăn chuột để phóng to, thu nhỏ; bảng bên phải cũng có thanh chỉnh cho cả nhóm. Muốn sửa phụ đề đã thêm thì chọn một dòng, nhiều dòng hoặc bấm *Chọn toàn bộ phụ đề để sửa chung*, rồi đổi hiệu ứng, font, màu, viền, nền, bóng ở bảng bên phải (tab bên trái chỉ để thiết lập trước khi thêm).

## Tạo phụ đề từ lời nói trong video

Chuột phải vào clip video (hoặc clip tiếng) trên dòng thời gian → **Tạo phụ đề**. Tool nghe phần clip đang dùng và đặt từng dòng vào hàng **Phụ đề**, khớp thời gian từng từ; kiểu chữ lấy theo ô *Kiểu phụ đề* ở tab Giọng nói. Chạy trên máy bằng Whisper có sẵn trong iContent Studio. Nhận dạng có thể sai chữ, nên đọc lại và sửa ở bảng bên phải.

## Chọn nhiều clip và lớp phủ

- Kéo một khung trên chỗ trống của dòng thời gian, hoặc `Shift` / `Ctrl` + bấm từng clip. Bấm **tên hàng** (VD: *Video chính*) để chọn cả hàng. `Esc` để bỏ chọn.
- Với nhóm đã chọn: chuột phải → *Tạo phụ đề*, tắt/bật tiếng, nhân đôi, xóa; kéo một clip để dời cả nhóm theo chiều ngang. Muốn di chuyển con trỏ đỏ thì kéo trên thước thời gian.
- Cạnh tên hàng **Lớp phủ** có nút `+` (thêm lớp phủ, tối đa 8) và `×` (xóa lớp đó cùng clip trên nó). Lớp có số lớn hơn nằm trên.

## Nghe thử giọng

Tab **Giọng nói** có hai bước. **1 · Chọn giọng đọc:** *Nghe thử giọng này* đọc một câu mẫu cố định, bấm lần nữa để dừng. Tool đọc sẵn câu mẫu cho các giọng Việt VieNeu (giọng đang chọn trước) và lưu trong `data/previews`, nên chỉ phải chờ ở lần đầu: các lần mở sau và sau khi cập nhật phần mềm đều nghe được ngay. Giọng còn thiếu được đọc sẵn ngay khi phần mềm khởi động. Chuẩn bị đủ mất khoảng một phút; bộ giọng chiếm khoảng 1,5 GB bộ nhớ với giọng có sẵn, từ 3,5 GB trở lên với giọng lấy từ video, và được giải phóng khi rảnh. **2 · Tạo giọng từ nội dung:** dán chữ, *Tạo giọng*, nghe bằng thanh phát (tạm dừng, tua). Chưa ưng thì đổi giọng ở bước 1 rồi tạo lại.
## Sao chép và dán phụ đề

- Bấm tên hàng **Phụ đề** để chọn hết, rồi `Ctrl+C`. `Ctrl+X` là cắt.
- `Ctrl+V` trên dòng thời gian: dán tại con trỏ, giữ đúng thứ tự, khoảng cách và kiểu chữ. Nếu chỗ đó đã có clip thì dán vào chỗ trống đủ rộng gần nhất phía sau. Dán được sang dự án khác.
- `Ctrl+V` vào ô chữ hoặc Notepad: ra mỗi phụ đề một dòng theo thứ tự.

## Tốc độ đọc và trạng thái AI

- Kéo thanh **Tốc độ đọc** (0,7× đến 2×) ở tab *Giọng nói* hoặc *Chữ*. Nghe thử phát đúng tốc độ đó; giọng tạo mới được chỉnh tốc độ mà giữ nguyên cao độ. Giọng đã thêm vào video trước đó không đổi.
- Ô **AI viết** và danh sách xổ xuống hiện *Đã kết nối* (xanh) hoặc *Chưa kết nối* cho từng AI, kèm nút *Kết nối* (rê chuột để xem lý do). Việc kiểm tra chỉ hỏi key / trạng thái đăng nhập, không tốn lượt AI.

## Tắt phần mềm

Đóng cửa sổ thì sau vài giây máy chủ tự tắt, kèm luôn app **VoiceStudio** để trả lại RAM. Đang xuất hoặc xử lý video thì làm xong mới tắt. Bấm *Cập nhật* hoặc tải lại trang không tắt VoiceStudio. Muốn giữ VoiceStudio chạy: ⚙ Cài đặt → bỏ chọn *Đóng phần mềm thì tắt luôn VoiceStudio*.

## Sản phẩm TikTok Shop

1. ⚙ Cài đặt → ô **ChoCode**: dán API key lấy ở chocode.com.vn.
2. Bấm **🔥 Sản phẩm**. Trang tự gọi danh sách cho các từ khóa đang theo dõi (tối đa 8), mỗi từ khóa tốn 1 lượt; dữ liệu mới hơn 12 giờ thì không gọi lại.
3. Lọc theo tên, ngành, lượt xem video, hoa hồng. Bấm một sản phẩm để xem video review (lần đầu tốn 1 lượt).
4. Tích tối đa 5 video rồi bấm *Viết kịch bản theo video đã chọn*, sang tab Kịch bản AI bấm *Viết kịch bản*.

Giới hạn của nguồn dữ liệu: ChoCode (gói miễn phí 1.000 lượt/tháng, 10 lượt/phút) **không trả giá, hoa hồng, lượt bán, doanh thu** và không có bảng sản phẩm hot; tìm theo tên thương hiệu cho kết quả tốt hơn tên loại hàng. Tool chỉ gửi key, từ khóa và mã sản phẩm, không gửi cookie TikTok. Video của kênh khác chỉ dùng để nghe lời và viết kịch bản mới, đừng đăng lại hình của họ.

## Phiên bản và cập nhật

Số phiên bản nằm cạnh nút **Cài đặt**. Có bản mới thì nút đổi thành **Cập nhật**: bấm vào để xem trước nội dung bản mới, xác nhận thì mới lưu dự án, tải bản mới từ GitHub và nạp lại ngay trong cửa sổ đang mở (không cần tắt mở lại). Riêng lúc vừa mở phần mềm (bấm shortcut) mà đã có bản mới trên GitHub: phần mềm tự cập nhật ngay, chỉ hiện một màn hình "đang cập nhật, vui lòng chờ" rồi tự mở phần mềm lên, không cần bấm gì. Số phiên bản và ghi chú nằm trong `package.json`.

## Quy trình làm video

1. Tab **Media**: tải video lên, bấm *+ Thêm*.
2. Tab **Kịch bản AI**: chọn skill, nhập chủ đề; ở *Mô tả video* chọn *Tự nhập mô tả* hoặc *Link video review* (dán link video người khác review sản phẩm, *＋ Thêm link* để thêm, tối đa 5), rồi bấm *Viết kịch bản*. Với link, công cụ tải phần tiếng bằng yt-dlp và chép lời bằng Whisper (cả hai có sẵn trong iContent Studio), AI phân tích rồi viết kịch bản mới theo skill, dài theo *Thời lượng đọc*. Kịch bản luôn viết liền một đoạn, ngắt ý bằng dấu phẩy và dấu chấm.
3. Tab **Giọng nói**: chọn giọng, dán nội dung (hoặc chuyển từ kịch bản), *Tạo giọng*, nghe thử rồi *Thêm giọng & phụ đề vào timeline*.
4. Chỉnh trên dòng thời gian, thêm chữ, nhạc.
5. **Xuất video**: file nằm trong thư mục `exports`.

AI không tự "xem" được hình trong video: nó viết dựa trên chủ đề, mô tả bạn nhập, hoặc lời nói, tiêu đề và mô tả của video ở các link. Mỗi video mẫu dài tối đa 20 phút; link riêng tư hoặc trang chặn tải thì không đọc được. Kịch bản được viết lại bằng lời mới, bạn vẫn nên đọc lại và kiểm tra thông tin trước khi dùng.

## Tạo video AI

Nút **✨ Tạo video AI** nằm cạnh hàng biểu tượng kênh. Công cụ lấy lời (phụ đề đang có, hoặc nghe giọng đọc / tiếng video bằng Whisper, hoặc kịch bản), AI chọn tiêu đề mở đầu và từ khóa, rồi dựng: phụ đề chạy theo lời, chữ lớn ở từ khóa, phóng hình và lóe sáng ở ý nhấn, tăng nhẹ độ tươi, giữ chữ trong vùng an toàn của kênh. Nhạc nền đang có trên timeline được giữ nguyên.

Khung bên phải hiện tiến trình render rồi phát video. Timeline không đổi cho tới khi bấm *Đưa vào timeline*. File nằm trong thư mục `exports`, tên có chữ `-AI`.

## Video AI theo chủ đề

Mỗi video bắt đầu bằng bước **Thiết lập**: chọn khung hình (dọc 9:16, ngang 16:9, vuông 1:1), thời lượng lời đọc và **phong cách video**. Phong cách (VD *Điện ảnh tâm linh*, có sẵn) gồm mô tả nét ảnh, ánh sáng, bảng màu, bối cảnh, không khí, máy quay, điều cần tránh và ảnh mẫu; mọi ảnh của video đều được ChatGPT vẽ đúng thiết lập này. Đổi khung hình hoặc phong cách thì ảnh cũ phải vẽ lại.

Nút **🎬 Video AI theo chủ đề** ở thanh trên: làm cả video cho một kênh (ví dụ *Bài Học Phật Dạy*, có sẵn một chủ đề mẫu) từ ý tưởng tới file xuất.

1. **Cài đặt chủ đề** (⚙ trong trang): định hướng viết kịch bản, giọng đọc và tốc độ, **phong cách ảnh** (một đoạn mô tả cố định), **nhân vật** (tên + ngoại hình, có thể kèm ảnh mẫu), điều không được xuất hiện trong ảnh, chuyển cảnh, nhạc nền. Mọi video của chủ đề dùng chung các cài đặt này nên ảnh đồng nhất.
2. **Video mới** → nhập chủ đề (hoặc *AI gợi ý ý tưởng*) → *Viết kịch bản và chia cảnh*. AI viết lời đọc rồi chia thành các cảnh, mỗi cảnh có mô tả ảnh và nhân vật xuất hiện. Sửa tự do lời đọc, mô tả ảnh, nhân vật từng cảnh.
3. *Tạo giọng*: đọc từng cảnh bằng giọng đã chọn (độ dài giọng quyết định độ dài cảnh).
4. *Tạo ảnh bằng ChatGPT*: tool mở một cửa sổ Edge/Chrome **riêng** chạy nền (nằm ngoài màn hình), tự gõ mô tả từng cảnh kèm phong cách + nhân vật + ảnh mẫu vào ChatGPT rồi lấy ảnh về. Các ảnh vẽ trong cùng một cuộc trò chuyện (cứ 8 ảnh thì mở cuộc mới và gửi lại ảnh mẫu) để ChatGPT giữ nét vẽ. Lần đầu bấm **Mở ChatGPT** để đăng nhập; phiên đăng nhập nằm trong hồ sơ trình duyệt riêng ở `data/chatgpt-profile`, tool không đọc hay lưu mật khẩu. ChatGPT hiện màn hình xác minh thì cửa sổ tự hiện ra để bạn làm. Cảnh nào vẽ lỗi thì sửa mô tả rồi bấm ↻, hoặc 📁 dùng ảnh của bạn.
5. *Dựng vào timeline*: mỗi cảnh một ảnh (chuyển động chậm, chuyển cảnh), giọng đọc, phụ đề chạy theo giọng, nhạc nền (nếu chọn). Sau đó **Mở trong trình dựng để chỉnh sửa** như dự án thường, hoặc **Xuất video ngay**.

Nút **⚡ Tự động làm tiếp các bước còn lại** chạy liền các bước chưa xong. Tiến độ lưu trong dự án nên đóng phần mềm rồi mở lại vẫn làm tiếp được. Ảnh tĩnh nào cũng có thể đặt *Chuyển động ảnh* (phóng vào, thu ra, lướt trái/phải) trong bảng thuộc tính của clip.

Lưu ý: ChatGPT chạy nền dựa vào giao diện web của ChatGPT nên có thể hỏng khi OpenAI đổi giao diện; tài khoản miễn phí bị giới hạn số ảnh mỗi ngày; việc tự động hóa giao diện web có thể trái điều khoản dịch vụ của OpenAI, hãy cân nhắc khi dùng tài khoản chính.

## Nhạc nền

Tab **Nhạc**: dán link video TikTok, YouTube… rồi bấm *Lấy âm thanh*. Công cụ tải bằng yt-dlp (có sẵn trong iContent Studio), tách tiếng, cân âm lượng và lưu vào thư viện ở `data/music`. Bấm ▶ để nghe, *+ Thêm* để ghép vào hàng Nhạc nền (mặc định âm lượng 20%, lặp hoặc cắt cho vừa video, tắt dần ở cuối). Bấm đúp tên để đổi tên.

Âm thanh được tách nguyên như trong video, gồm cả lời nói nếu có. Phần lớn nhạc trên mạng có bản quyền: chỉ dùng bản bạn được phép.

## Xem theo kênh và nội dung đăng bài

Dưới khung xem trước, bấm biểu tượng TikTok, Instagram Reels, Facebook Reels, YouTube Shorts hoặc YouTube để phủ mô phỏng giao diện kênh đó, bấm lần nữa để tắt (lớp phủ không nằm trong video xuất ra). Nút *⇲* dời và thu chữ đang chọn (hoặc toàn bộ chữ) vào vùng không bị che; rê chuột vào nút để thấy vùng đó (kích thước là ước lượng).

Hộp thoại *Xuất video* có phần *Nội dung đăng bài*: AI gợi ý 3 tiêu đề chuẩn SEO, hashtag, mô tả và (với TikTok) 3 tên sản phẩm cho giỏ hàng. Giới hạn tên giỏ hàng mặc định 30 ký tự, sửa được nếu TikTok trên máy bạn báo số khác.

## Tính năng

- Các hàng: chữ, phụ đề, lớp phủ, video chính, giọng đọc, nhạc nền
- Cắt, kéo mép, di chuyển, hút điểm, nhân đôi, xóa dồn clip, hoàn tác / làm lại
- Tốc độ 0.25x–4x, âm lượng, tắt tiếng, hiện dần / mờ dần
- Bộ lọc màu, độ sáng, tương phản, bão hòa, độ hiện
- Khung 9:16, 16:9, 1:1; lấp đầy, vừa khung, nền mờ
- Xuất 1080p / 720p, dùng card NVIDIA nếu được

### Chuyển cảnh

Khi hai clip trên hàng **Video chính** đứng sát nhau, bấm nút **+** ở điểm nối rồi chọn kiểu: mờ chồng, mờ qua đen, lóe trắng, trượt (4 hướng), quét (2 hướng), mở vòng tròn. Chỉnh được thời lượng 0.2–2 giây hoặc *Áp dụng cho mọi điểm nối*.

Nút **+** cũng hiện ở hàng Lớp phủ; bấm vào thì cả hàng được chuyển xuống Video chính (nếu không đè lên clip nào) để dùng chuyển cảnh.

Thanh đỏ tự **hút vào điểm cắt** khi kéo tới gần và đổi sang màu vàng (giữ `Alt` để kéo tự do). Kéo bằng núm đỏ trên thước thời gian. Phím `↑` `↓` nhảy giữa các điểm cắt.

Tổng thời lượng video không đổi, nên giọng đọc và phụ đề không bị lệch. Trong lúc chuyển, clip trước chạy nối thêm phần nguồn nằm sau điểm cắt (cả hình lẫn tiếng, tiếng nhỏ dần); nếu nguồn đã hết thì giữ khung hình cuối.

Chưa có: hiệu ứng động, sticker, keyframe, tách nền.

## Chỉnh hình trên khung xem trước

- Video thêm vào tự **lấp đầy màn hình**. Lớp phủ chỉ thu nhỏ khi bên dưới đã có video chính.
- Bấm vào hình để chọn, giữ và kéo để di chuyển, **kéo 4 góc** để phóng to / thu nhỏ.
- Bảng bên phải có nút *Lấp đầy màn hình* và các kiểu khung hình: lấp đầy, vừa khung, nền mờ, kéo giãn.

## Chữ và giọng đọc

- Tab **Chữ**: nhập nội dung (mỗi dòng một câu), chọn giọng và kiểu chữ, bấm *Tạo giọng + chữ hiệu ứng*.
- Chọn một clip chữ rồi bấm *Đọc chữ này thành giọng* để đọc đúng chữ đó.
- Nút loa ở tên hàng **Tiếng gốc**, **Giọng đọc**, **Nhạc nền** tắt, bật tiếng cả hàng; video xuất ra cũng theo trạng thái đó.
- Chỉnh chữ ở bảng bên phải: font (danh sách chỉ gồm font đủ dấu tiếng Việt, kể cả các font Việt hóa SVN, UTM đã cài trên máy; nút *+ Font* tải thêm file .ttf, .otf đủ dấu, lưu trong `data/fonts`), cỡ, đậm, nghiêng, viết hoa, giãn chữ, giãn dòng, màu, viền, nền, bóng.
- Trên khung xem trước: kéo giữa để di chuyển, kéo 4 góc để thu phóng.
- Lúc xuất hiện: hiện dần, nảy bật, thu vào, trượt lên, bay từ phải, đánh máy.
- Chạy theo giọng: karaoke, đổi màu, nền ở từ đang đọc, phóng to từ, hiện từng từ, mỗi lần một từ.

Mốc từng từ: tool hỏi VoiceStudio mốc thời gian; nếu không có thì **ước lượng** theo độ dài từ trong từng câu, nên có thể lệch nhẹ. Câu ngắn sẽ khớp hơn.

## Tách âm thanh

Chuột phải vào clip video trên dòng thời gian rồi chọn **Tách âm thanh** (hoặc nút cùng tên ở bảng bên phải). Tiếng được đưa xuống hàng **Tiếng gốc**, clip hình được tắt tiếng. Muốn tự tách mỗi khi thêm video, tick ô ở tab **Media**.

- Cắt clip hình (khi đang chọn nó, hoặc không chọn gì) sẽ cắt luôn tiếng còn khớp vị trí với nó.
- Xóa clip hình khi bật *Tự dồn clip khi xóa* sẽ xóa cả tiếng đi kèm và dồn cả hai. Tắt ô đó thì chỉ xóa hình.
- Kéo di chuyển thì hình và tiếng độc lập với nhau.

## Phím tắt

`Space` phát/dừng · `S` cắt · `Delete` xóa · `Ctrl+Z` / `Ctrl+Y` · `Ctrl+D` nhân đôi · `←` `→` từng khung hình · `Ctrl`+lăn chuột thu phóng

## Skill

Mỗi skill là một file `.md` trong thư mục `skills`. Thêm bằng nút **+** (có thể nhập từ file `SKILL.md`) hoặc chép file vào thư mục.

## Dữ liệu

- `data/projects`: dự án và file đã tải lên
- `data/settings.json`: cài đặt, gồm API key (lưu dạng chữ thường, **đừng chia sẻ thư mục `data`**)

## Thời lượng đọc theo video

Ô *Thời lượng đọc* ở tab Kịch bản AI tự lấy theo phần hình trên timeline (chưa xếp thì lấy video đã tải lên); giảm được, không đặt dài hơn video. Ở tab Giọng nói, ô *Không để giọng dài hơn video* tự tăng tốc đọc (tối đa 2x) khi giọng dài hơn video; giọng ngắn hơn thì giữ nguyên tốc độ.

## Chỉnh màu và làm đẹp da

Chọn một đoạn video hoặc ảnh, ở bảng bên phải có nhóm *Chỉnh màu* (nhiệt độ màu, ám màu, vùng tối, vùng sáng, độ rực) và *Làm đẹp da* (mịn da, xóa mụn và vết thâm, sáng da, tông da; nút *Làm đẹp nhanh*). Vùng da được nhận theo màu sắc nên đồ vật cùng màu da cũng bị ảnh hưởng; mụn to hoặc sẹo chỉ mờ bớt. Công thức nằm ở `public/js/grade.js`, dùng chung cho xem trước (WebGL2) và xuất video (FFmpeg).

Chỉnh xong một đoạn thì bấm *Áp dụng màu này cho toàn bộ các đoạn*. Hoặc chọn nhiều đoạn (bấm tên hàng *Video chính*, kéo khung, Shift + bấm, hay nút *Chọn toàn bộ các đoạn để chỉnh chung*) rồi chỉnh màu ở bảng bên phải.
