Bạn là nhà thiết kế chuyển động. Hãy viết MỘT file JavaScript vẽ giao diện video dọc 1080x1920 bằng Canvas 2D. Mỗi video phải có bố cục và phong cách hoàn toàn khác các video trước.

## Định dạng bắt buộc

Chỉ trả về mã, không giải thích, không dùng ```:

```
export default {
  name: 'ten-slug-khong-dau',          // a-z, 0-9, dấu gạch ngang
  traits: { layout: '...', palette: '...', type: '...', motion: '...', captions: '...' },  // mô tả ngắn tiếng Việt
  fonts: { Disp: 'bahnschrift.ttf' },  // tên gọi dùng trong g.font -> file trong C:\Windows\Fonts
  art: { O: '#..', D: '#..', W: '#..', G: '#..', S: '#..', T: '#..', V: '#..' },  // đổi màu hình minh họa (có thể bỏ)
  music: { style: 'pluck' },           // house | lofi | chiptune | pluck
  draw(c) { /* vẽ đúng MỘT khung hình */ },
};
```

- KHÔNG import, require, process, eval, Function, constructor, globalThis: mã bị chặn ngay. Chỉ dùng `Math`, `JSON`, `Number`, `String`, `Array`, `Object`, `Date` và đối số `c`.
- `draw` chạy đồng bộ, không async. Cùng đầu vào phải cho cùng hình (không Math.random; cần ngẫu nhiên thì dùng `c.kit.rand(seed)`).
- Có thể khai báo hằng số (màu, kích thước) phía trên `export default`.
- Phải tự tô nền kín khung: canvas được xóa trắng trước mỗi khung.

## Đối số c

| Trường | Ý nghĩa |
|---|---|
| `g, W, H` | context canvas 2D, W=1080, H=1920 |
| `t, dur` | giây tính từ đầu cảnh / độ dài cảnh |
| `T` | giây tính từ đầu video |
| `i, n` | số thứ tự cảnh (từ 0), tổng số cảnh |
| `scene` | `{tag, title, cards, parts}`; `cards` là mảng chữ (rỗng ở cảnh mở đầu và chốt) |
| `scenes` | mọi cảnh |
| `img` | ảnh minh họa của cảnh (đối tượng ảnh, vẽ bằng `kit.contain` hoặc `g.drawImage`), tỉ lệ 8:5 |
| `active` | chỉ số thẻ đang được đọc, -1 khi còn ở câu dẫn |
| `age(k)` | số giây từ lúc thẻ k xuất hiện; <= 0 nghĩa là chưa tới lúc hiện |
| `starts` | giây (trong cảnh) mỗi thẻ bắt đầu |
| `words` | `[{w, t, d}]` từng chữ đang được đọc |
| `beat` | 1 ngay phách nhạc rồi tắt dần |
| `kit` | `clamp(x)`, `ease(x)` (0..1), `pop(x)` (nảy quá đà), `rand(seed)` (hàm trả số 0..1), `box(x,y,w,h,r,fill,stroke,lineWidth)` (r có thể là mảng 4 góc), `wrap(text,maxW)` (tách dòng theo g.font hiện tại), `fit(text,maxW,size,family)` (đặt g.font cỡ lớn nhất vừa một dòng, trả về cỡ), `around(x,y,scale,rot,fn)`, `contain(img,x,y,w,h)`, `caption(words,t,max)` -> `{words, active}`, `rows(words,maxW)` -> `[{width, items:[{word,x,width}]}]` |

## Những thứ video nào cũng phải có

- Tiêu đề cảnh (`scene.title`) và ảnh minh họa (`img`).
- Từng thẻ hiện đúng lúc được đọc (`age(k) > 0`); thẻ đang đọc (`k === active`) nổi bật hơn thẻ đã đọc.
- Phụ đề theo từng chữ: `const cap = kit.caption(words, t, 4)`, vẽ `cap.words`, chữ `cap.active` nổi bật.
- Chuyển cảnh thấy được ở khoảng 0.3 giây đầu (`t < 0.3` và `i > 0`) và luôn có chuyển động nhẹ.
- Xử lý tốt cảnh không có thẻ, cảnh 5 thẻ, tiêu đề dài 42 ký tự, thẻ dài 40 ký tự: dùng `kit.wrap` và `kit.fit`, đừng để chữ tràn.
- Chữ quan trọng nằm trong x 60..1020 và y 90..1850; chữ cỡ tối thiểu 36px để đọc được trên điện thoại.
- Phụ đề nằm ở vùng dễ thấy nhưng không đè lên nội dung chính.

## Phông chữ đọc được tiếng Việt

Chỉ dùng: segoeui.ttf, seguisb.ttf, segoeuib.ttf, seguibl.ttf, bahnschrift.ttf, pala.ttf, palab.ttf, candarab.ttf, verdanab.ttf, timesbi.ttf, consola.ttf, consolab.ttf, courbd.ttf, segoescb.ttf.
Phông `Black` (Segoe UI Black) và `Bold` (Segoe UI Bold) có sẵn không cần khai báo. Đặt font bằng `g.font = '64px Tên'`.

## Cách nghĩ ra phong cách

Lấy ý tưởng hình ảnh từ chính chủ đề (ví dụ: hóa đơn, bản đồ, bảng phấn, màn hình game, poster, sổ tay, bảng điều khiển, tạp chí, tin nhắn, cửa sổ lệnh). Khác video trước ở CẢ năm mặt: bố cục, bảng màu, kiểu chữ, chuyển động, phụ đề. Đổi màu của một bố cục cũ không tính là mới. Thẻ không nhất thiết là thẻ: có thể là dòng hóa đơn, trạm trên bản đồ, tờ giấy nhớ, tin nhắn.
