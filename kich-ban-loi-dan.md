# Kịch bản lời dẫn – Buổi 2 Vibe Coding

**[00:00] Vibe code một phần mềm nội bộ, từ ý tưởng đến chạy thật**

Chào mừng anh chị đến với buổi hai của khóa đào tạo AI Agent. Hôm nay, mình sẽ cùng vibe code một phần mềm nội bộ, đi trọn con đường từ ý tưởng đến chạy thật. Đồng hành cùng anh chị là hai trainer, Văn Hiền và Nguyên Lee.

## [00:14] Mục 1: Mở đầu và ôn bài

*Lời chuyển mục:* Trước khi bắt tay vào làm, mình dành vài phút ôn lại buổi một và xem trước lộ trình hôm nay.

**[00:20] Anh chị nhớ gì từ buổi 1?**

Đầu tiên, anh chị còn nhớ gì từ buổi một? Một là nền tảng, tức những kiến thức cơ bản về AI Agent. Hai là cấu trúc tư duy, cách nghĩ để dùng AI Agent tốt nhất. Ba là cách nó vận hành. Hiểu nó chạy thế nào thì mới dùng đúng. Anh chị thử nghĩ xem ba điều mình tâm đắc nhất là gì. Đó chính là nền cho buổi hôm nay.

**[00:45] Hai module, một vòng từ ý tưởng tới chạy thật**

Từ nền tảng đó, buổi hôm nay được chia thành hai module. Module một là dùng Claude cho việc hằng ngày: làm slide, nghiên cứu, kiểm tra hợp đồng, recap cuộc họp, edit video, kiểm tra email, lịch, và thiết kế landing page. Module hai là vibe code một app nội bộ. Đi từ bộ khung gồm đăng nhập, backend, database, hosting, cho tới AI hóa, bảo mật, kiểm thử và đưa lên mạng. Cả hai ghép thành một vòng khép kín, từ lên kế hoạch cho đến deploy.

**[01:17] Một buổi khoảng 2,5 – 3 giờ**

Về thời gian, cả buổi kéo dài khoảng hai tiếng rưỡi đến ba tiếng. Mười phút mở đầu và ôn bài. Mười phút về cách đóng gói một AI Agent. Mười phút xem Claude trong thực tế. Mười phút thực hành build một skill. Hai mươi lăm phút về vibe code và bài toán CRM. Bốn mươi lăm phút từ plan tới GitHub. Ba mươi lăm phút cho database, AI hóa và phân quyền. Hai mươi lăm phút deploy và kiểm thử. Cuối cùng là mười lăm phút tổng kết, hỏi đáp.

**[01:52] Anh chị cần sẵn những tài khoản nào**

Để theo kịp phần thực hành, anh chị chuẩn bị sẵn bốn tài khoản. Claude gói Pro, hoặc Max 5x trở lên, tùy khả năng tài chính của mình. GitHub, để lưu và backup các phiên bản. Supabase, để lưu database. Và Vercel, để đưa app lên mạng.

## [02:13] Mục 2: AI Agent gồm những gì?

*Lời chuyển mục:* Chuẩn bị xong rồi, mình bước sang mục tiếp theo. Trước khi giao việc cho AI, cần hiểu rõ một AI Agent được tạo nên từ những gì.

**[02:22] Đóng gói một AI Agent: ghép 5 phần lại**

Đóng gói một AI Agent, thực chất là ghép năm phần lại với nhau, theo ba bước. Bước một, chọn bộ não: một model hợp với công việc, có thể là Haiku, Sonnet hay Opus. Bước hai, viết bối cảnh, công việc và quy tắc: mình là ai, việc cần làm là gì, làm theo cách nào, giới hạn ra sao. Bước ba, nối công cụ rồi chạy: cho agent kết nối các app cần dùng, chạy thử, và con người duyệt kết quả cuối.

**[02:51] Mỗi AI Agent có 5 phần**

Nhìn lại cho rõ, mỗi AI Agent có đủ năm phần. Thứ nhất, bộ não, là model AI biết hiểu và suy luận. Thứ hai, bối cảnh, là thông tin agent cần biết về mình và công việc. Thứ ba, công việc, là việc cụ thể mình giao cho agent. Thứ tư, quy tắc, là cách làm và giới hạn nó phải theo. Và thứ năm, công cụ, là những ứng dụng agent dùng để hành động.

**[03:19] Công cụ: agent kết nối được với app nào?**

Riêng phần công cụ, câu hỏi cần đặt ra là: agent kết nối được với app nào? Như trên màn hình, trang Connectors của Claude cho phép nối với Google Drive, Gmail, Google Calendar và nhiều công cụ khác.

## [03:32] Mục 3: Claude trong thực tế

*Lời chuyển mục:* Hiểu cấu tạo của agent rồi, giờ mình xem nó hiện ra thế nào trong thực tế, cụ thể là trong Claude.

**[03:39] Claude có những cách dùng nào?**

Claude có ba cách dùng mà anh chị nên biết. Claude Cowork, dùng cho việc hằng ngày. Claude Code, dùng để build phần mềm và công cụ. Và Skill cùng MCP, để dạy Claude cách làm việc và nối nó với công cụ bên ngoài. Mình đi lần lượt từng cái.

**[03:59] Giao việc, để Claude làm cùng mình**

Với Cowork, anh chị giao việc và Claude làm cùng mình. Qua Chrome extension, Claude làm ngay trên trình duyệt: mở web, đọc trang, thao tác thay mình. Ở chế độ toàn màn hình, nó như một ứng dụng trên máy: mình giao việc, nó làm với file, mình duyệt kết quả. Cách này hợp với người không code, để nghiên cứu, soạn tài liệu hay recap cuộc họp.

**[04:22] Build công cụ cho đơn vị mình**

Còn khi cần tự tạo ra công cụ cho đơn vị mình, anh chị dùng Claude Code. Ví dụ phần mềm quản lý quy trình, công việc, khách hàng. Các tool nội bộ nhỏ, giải đúng bài toán của đội. Hạ tầng như database, hosting, deploy để hệ thống chạy ổn. Và web, app để nhân sự trong đơn vị dùng ngay. Đây cũng chính là công cụ mình sẽ dùng để vibe code hôm nay.

**[04:49] Skill dạy cách làm, MCP nối công cụ**

Để Claude làm việc đúng kiểu của mình, ta có thêm Skill và MCP. Skill dạy Claude làm một loại việc theo đúng quy trình của mình, và dùng lại nhiều lần. MCP nối Claude với app bên ngoài như Google Drive, Gmail, Google Calendar, để lấy dữ liệu và thao tác. Skill là cách làm, MCP là công cụ. Ghép lại, ta có một agent làm việc thật.

## [05:14] Mục 4: Module 1 và thực hành

*Lời chuyển mục:* Lý thuyết vậy là đủ để bắt đầu. Bây giờ mình vào module một, và thử làm thật ngay.

**[05:22] Claude cho các việc hằng ngày**

Đây là những việc hằng ngày mà Claude có thể giúp. Thiết kế slide từ nội dung thô. Nghiên cứu, tìm và tổng hợp thông tin. Kiểm tra hợp đồng, soi các điều khoản cần chú ý. Recap cuộc họp thành ghi chú và việc cần làm. Và hỗ trợ dựng video. Phần này sẽ được làm mẫu trực tiếp, nhanh và dễ, để anh chị dùng được ngay.

**[05:47] Mỗi người build 1 skill và 1 web hoặc app**

Xem mẫu xong thì đến lượt anh chị. Mỗi người sẽ build một skill, và một web hoặc app. Skill dành cho đơn vị mình đang công tác, làm theo quy trình trainer hướng dẫn. Web hoặc app cũng cho đơn vị mình, đi từ plan tới chạy thật theo từng bước. Và đừng lo, hai trainer sẽ hỗ trợ trực tiếp khi anh chị bị vướng.

## [06:09] Mục 5: Vibe code là gì?

*Lời chuyển mục:* Để build được cái web hoặc app đó, mình cần một cách làm mới. Mục tiếp theo: vibe code.

**[06:16] Làm việc với một lập trình viên giỏi**

Hãy hình dung vibe code giống như làm việc với một lập trình viên giỏi. Mình mô tả mong muốn bằng lời, AI Agent làm theo. Mình góp ý, nó sửa, cứ lặp lại như vậy. Góp ý càng cụ thể, kết quả càng đúng. Lưu ý, anh chị vẫn cần hiểu nền tảng công nghệ cơ bản. Cách này hợp nhất với dự án cá nhân, công cụ nội bộ, hoặc bản MVP dùng được đầu tiên. Và trước khi brief cho AI, hãy tự trả lời ba câu hỏi.

**[06:47] Ba câu hỏi, trả lời bằng ví dụ CRM**

Mình trả lời thử ba câu đó bằng ví dụ một hệ thống CRM, tức quản lý khách hàng. Câu một, ai đang gặp vấn đề gì? Nhân viên kinh doanh phải nhập thông tin khách bằng tay, rất mất thời gian. Câu hai, họ đang xoay sở ra sao? Nhập từng ô một, ghi chú rời rạc ở nhiều nơi để chữa cháy. Câu ba, nếu không build thì mất gì? Mất thời gian, và mất cơ hội vì quên việc cần làm với khách. Viết rõ ba câu này ra, AI Agent mới lên kế hoạch đúng bài toán.

## [07:20] Mục 6: Một phần mềm gồm những gì?

*Lời chuyển mục:* Đã biết mình cần giải bài toán nào. Nhưng để brief cho đúng, anh chị nên biết một phần mềm gồm những bộ phận gì.

**[07:28] Một phần mềm giống như một nhà hàng**

Cứ hình dung một phần mềm giống như một nhà hàng. Khách chỉ thấy món ra món vào, còn bếp và kho làm việc ngầm bên trong. Phòng ăn là frontend, giao diện ai cũng thấy. Gian bếp là backend, nhận order từ phòng ăn và xử lý ngầm bên trong. Nhà kho là database, lưu dữ liệu lâu dài như khách hàng, khuyến mãi, nội dung họp, lịch sử chỉnh sửa. Người gác cổng là authentication, xác minh ai được vào và phân quyền. Còn nhà cung cấp là API và MCP, công cụ bên ngoài nối vào hệ thống, giống như cắm USB.

**[08:04] Authentication: ai được vào, được làm gì**

Nói kỹ hơn về người gác cổng. Nhà hàng đông khách thì phải xác minh vai trò rồi mới cho vào. Admin có quyền cao nhất, xóa được cả thành viên, giống như cho một nhân viên nghỉ việc. Quản lý được duyệt, sửa, xóa dữ liệu của nhóm. Nhân viên chỉ làm đúng phần việc của mình.

**[08:24] Kết nối công cụ bên ngoài**

Còn về nhà cung cấp, có ba cách để kết nối với bên ngoài. API là cổng để hệ thống mình gọi sang công cụ khác, ví dụ Claude API. MCP kết nối AI với ứng dụng bên ngoài để lấy thêm dữ liệu. Và bên thứ ba là đối tác trung gian, cũng nối vào như cắm USB. Nhờ vậy, công cụ của mình hiệu quả hơn và lấy được nhiều dữ liệu hơn.

## [08:48] Mục 7: Bài toán CRM và lên plan

*Lời chuyển mục:* Nắm được các bộ phận rồi, giờ mình áp dụng vào một bài toán thật, rồi bắt đầu bước đầu tiên: lên kế hoạch.

**[08:55] Xây CRM nội bộ cho đội kinh doanh**

Bài toán ví dụ là xây một CRM nội bộ cho đội kinh doanh. Nhiều nơi mua CRM mà không dùng, vì nó không khớp bài toán riêng của công ty, và nhập liệu từng ô quá rối khiến nhân sự ngại. Có AI Agent thì khác. Chỉ cần đưa nội dung thô như hội thoại, cuộc họp vào, agent tự điền thông tin khách. Nối thêm Fireflies để lấy recap cuộc họp. Và agent còn nhắc nhân viên sale những việc bị quên.

**[09:23] Từ ý tưởng đến chạy thật trên máy mình**

Để làm ra CRM đó, mình đi qua bốn bước. Một, lên plan trong Claude Code, kể vấn đề, ý tưởng, công nghệ, rồi nhờ AI hỏi ngược lại. Hai, thiết kế giao diện bằng Claude Design, dùng được cả trên máy tính lẫn điện thoại. Ba, chạy localhost, để AI biến bản vẽ thành app chạy trên máy mình. Bốn, lưu phiên bản bằng Git, và backup lên GitHub.

**[09:50] Một plan tốt trả lời 5 thứ**

Bắt đầu với bước một. Một plan tốt cần trả lời được năm thứ. Vấn đề cần giải. Ý tưởng chính và các module chức năng. Công nghệ, như Supabase, Vercel, Claude API, giao diện tiếng Anh và tiếng Việt. Ứng dụng tham khảo về giao diện hoặc chức năng. Và cho AI hỏi ngược lại mình. Mẹo nhỏ: chọn chế độ plan thì nó chỉ lập kế hoạch chứ chưa code. Plan kỹ thì đỡ phải đập đi xây lại, đỡ tốn token.

**[10:23] Mẫu prompt lên plan**

Anh chị có thể viết prompt theo mẫu sau. Vấn đề: đội sale nhập liệu thủ công và hay quên việc. Ý tưởng: CRM nội bộ, quản lý cơ hội và hành trình khách hàng, có AI Agent tự điền thông tin. Công nghệ: Supabase lưu database, Vercel để deploy, Claude API cho phần AI, giao diện Anh và Việt. Tham khảo: một ứng dụng có giao diện hoặc chức năng mà mình thích.

**[10:49] Cho AI hỏi ngược lại mình**

Gửi xong, đừng vội để AI lập plan ngay. Hãy nói: từ những thông tin này, bạn hãy chủ động đặt thêm câu hỏi để hiểu rõ nhu cầu của mình trước khi lập plan. AI sẽ đưa ra các câu hỏi khảo sát, có sẵn vài lựa chọn. Nếu không ưng, anh chị chọn phương án khác, tự viết và mô tả cho nó hiểu.

## [11:10] Mục 8: Thiết kế và chạy trên máy

*Lời chuyển mục:* Có plan trong tay rồi, mình chuyển sang bước hai và bước ba: vẽ giao diện, rồi cho app chạy.

**[11:17] Vẽ bản phác thảo trước khi code**

Nguyên tắc là vẽ bản phác thảo trước khi code. Brief rõ giao diện và trải nghiệm: dùng được trên máy tính lẫn điện thoại, vì nhân viên lúc ngồi máy, lúc đi gặp khách. Dùng Claude Design dựng giao diện ban đầu mà chưa cần code. Ngày trước phải dùng Figma. Mục nào chưa hợp thì nhờ AI sửa, tới khi ưng bản vẽ đầu tiên.

**[11:40] Từ plan sang bản vẽ**

Tóm lại, đi từ plan sang bản vẽ như sau. Có plan xong mới vẽ, không vẽ ngay từ đầu. Nhờ AI phác thảo giao diện và các thao tác trên app, dựa trên plan. Chỉnh từng màn hình, đủ để triển khai thì sang bước code.

**[11:56] Biến bản vẽ thành app chạy trên máy mình**

Bản vẽ ổn rồi, đã đến lúc biến nó thành app thật. Chuyển từ chế độ plan sang auto, AI tự code, tự chỉnh, biến ý tưởng thành app đang chạy. App chạy trên localhost, tức ngay trên máy mình. Chỉ mình thấy, không copy gửi ai được. Chạy thử, thấy lỗi thì nhờ AI tìm và sửa.

## [12:18] Mục 9: Lưu phiên bản và database

*Lời chuyển mục:* App đã chạy trên máy. Việc tiếp theo là giữ nó cho an toàn: lưu phiên bản, backup, và chuẩn bị nơi chứa dữ liệu.

**[12:27] Git: đóng gói v1, v2, v3…**

Bước bốn là lưu phiên bản bằng Git. Mỗi phiên bản được đóng gói tại thời điểm đó, nâng cấp hay quay lui đều dễ. Không cần nhớ lệnh. Chỉ cần chat: lưu phiên bản này bằng git. AI tự lo phần còn lại. Thử ngay đi: đổi hẳn màu và phông chữ, rồi nhờ nó quay về bản đã lưu.

**[12:49] GitHub: kho lưu trữ trên mạng**

Git lưu trên máy. Muốn chắc hơn nữa thì đẩy lên GitHub. GitHub là nền tảng của Microsoft, để lưu source code trên đám mây. Hỏng máy, hỏng ổ cứng, đổi thiết bị, anh chị vẫn làm tiếp dự án dễ dàng. Mọi phiên bản đều được lưu lại, và dùng được ở thiết bị khác.

**[13:10] Supabase và mã khóa bí mật**

Code đã an toàn, còn dữ liệu thì sao? Mình dùng Supabase. Supabase là nơi lưu database trên mạng, miễn phí, liên kết thẳng với tài khoản GitHub. Để lấy được dữ liệu, cần một API key. Nó là mã bí mật, như chiếc chìa khóa mở cửa. Và chìa khóa thì phải giữ thật kỹ.

**[13:32] API key: ba điều nhớ kỹ**

Anh chị nhớ kỹ ba điều về API key. Một, không dán vào khung chat với AI. Lộ key là có thể mất tiền nếu dịch vụ trả phí. Hai, lưu trong file .env.local trên máy mình, không đưa lên mạng. Ba, khi cần xem lại, cứ mở đúng file đó trong thư mục dự án.

## [13:53] Mục 10: AI hóa và phân quyền

*Lời chuyển mục:* Khung app và dữ liệu đã sẵn. Giờ đến phần thú vị nhất: đưa AI vào trong app, và quy định ai được làm gì.

**[14:02] Nhúng AI Agent vào trong app**

AI hóa ứng dụng nghĩa là nhúng AI Agent vào ngay trong app của mình. Trước đây, mình chat trực tiếp trên app Claude, Gemini hay ChatGPT. Bây giờ, app của mình gọi AI qua Claude API, hoặc API của OpenAI, Google. AI chính là bộ não. Mỗi API key ghi nhận yêu cầu gì, model nào, đầu ra gì, và tốn bao nhiêu token.

**[14:27] Ba khái niệm anh chị sẽ gặp**

Khi làm phần này, anh chị sẽ gặp ba khái niệm. Tool use: AI gọi các công cụ hoặc chức năng của hệ thống để làm việc. Human in the loop: con người duyệt cuối cùng trước khi dữ liệu vào hệ thống. Và structured output: AI trả kết quả đúng khuôn, để đưa thẳng vào database.

**[14:46] Có người duyệt, và chọn đúng model**

Hai mẹo quan trọng: có người duyệt, và chọn đúng model. Việc dễ thì để AI tự làm, việc khó thì người duyệt cuối. Ví dụ AI đọc hội thoại, rút ra tên khách, liên hệ, nhu cầu, lời sale hứa, bước tiếp theo, rồi mình duyệt, sửa hoặc xóa. Về model: Haiku rẻ, nhưng ít thông minh hơn. Sonnet vừa tầm, giá hợp lý, hợp để xử lý thông tin khách. Còn Opus mạnh nhất, và giá cũng cao.

**[15:17] Ví dụ phân quyền cho CRM**

AI đã vào app, nên phải quy định rõ quyền của từng người. Đây là ví dụ cho CRM. Admin có toàn quyền, gồm cả quyền của quản lý và nhân viên, được chỉnh cấu hình và bảo mật. Quản lý được duyệt, sửa, xóa dữ liệu. Nhân viên kinh doanh nhập liệu và dùng AI tối đa mười lần một ngày cho đỡ tốn token. Không được xóa hay sửa dữ liệu có sẵn, chỉ thêm tiến trình làm việc với khách.

**[15:43] Cách nhờ AI làm phân quyền**

Cách làm rất đơn giản: mô tả bằng lời trong khung chat. Nói rằng hệ thống có ba cấp: admin, quản lý, và nhân viên kinh doanh. Nhân viên kinh doanh được nhập liệu, và dùng AI tối đa mười lần một ngày. Chỉ admin và quản lý mới được xóa, sửa dữ liệu có sẵn. Rồi AI sẽ code và deploy phân quyền lên hệ thống luôn.

## [16:07] Mục 11: Đưa lên mạng và kiểm thử

*Lời chuyển mục:* App giờ đã có AI và phân quyền. Chặng cuối cùng: đưa nó lên mạng cho mọi người dùng, và kiểm thử trước khi dùng thật.

**[16:16] Vercel ở ngoài, Supabase ở trong**

Khi deploy, anh chị nhớ: Vercel ở ngoài, Supabase ở trong. Vercel lo frontend, phần ai cũng thấy. Đăng ký tài khoản rồi nối với GitHub. Supabase lo backend và database, nơi lưu dữ liệu. Nối Vercel, Supabase, GitHub và Claude, để dữ liệu chạy thông từ app tới database và ngược lại. Làm vậy thì nhiều người, kể cả người bên ngoài, đều dùng được.

**[16:43] Kiểm thử 3 phần trước khi dùng thật**

Nhưng trước khi dùng thật, hãy kiểm thử ba phần. Một, tính năng: thử toàn bộ tính năng trên hệ thống. Hai, kiểm thử phần AI Agent. Ba, bug và bảo mật: theo checklist các lỗi phổ biến, nhờ AI đánh giá và sửa luôn. Nếu chưa public, anh chị test thẳng trên hệ thống thật cũng được.

**[17:05] Anh chị đã đi hết từ A tới Z**

Và đến đây, mình cùng nhìn lại. Anh chị đã đi hết từ A tới Z: lên kế hoạch, thiết kế, dựng app và database, đưa AI vào, phân quyền, deploy, kết nối MCP, API, và kiểm thử. Ngay tuần đầu tiên, anh chị đã có thể có một bản MVP dùng được. Có câu hỏi nào không ạ? Cảm ơn anh chị, và hẹn gặp lại.
