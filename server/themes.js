// Chủ đề kênh (ví dụ "Bài Học Phật Dạy"): lưu cách viết kịch bản, giọng đọc, phong cách ảnh và nhân vật để mọi video của kênh đồng nhất.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, HttpError, newId, readJson, writeJson } from './store.js';

const DIR = path.join(DATA, 'themes');
const RATIOS = ['9:16', '16:9', '1:1'];
const TRANSITIONS = ['', 'random', 'fade', 'fadeblack', 'fadewhite', 'slideleft', 'slideright', 'wipeleft', 'wiperight', 'circleopen'];
const REF = /^[\w-]{1,60}\.(png|jpe?g|webp)$/i;
const MAX_CHARACTERS = 8;

const SEED = {
  name: 'Bài Học Phật Dạy',
  areas: [
    { name: 'Thân (sức khỏe, cơ thể)', subs: ['giấc ngủ', 'ăn uống và thói quen', 'bệnh tật và già đi', 'hơi thở và sự thư giãn', 'làm việc quá sức', 'thân thể và cái chết'] },
    { name: 'Tâm (cảm xúc, nội tâm)', subs: ['giận dữ', 'lo âu và sợ hãi', 'buồn và mất mát', 'ghen tị và so sánh', 'cô đơn', 'buông bỏ và chấp niệm', 'tha thứ'] },
    { name: 'Trí (nhận thức, trí tuệ)', subs: ['suy nghĩ tiêu cực', 'cái tôi và sự kiêu ngạo', 'tư duy và phán xét', 'học hỏi và khiêm tốn', 'vô thường', 'chánh niệm và tỉnh thức'] },
    { name: 'Gia đình', subs: ['cha mẹ già', 'dạy con', 'vợ chồng', 'anh chị em', 'mẹ chồng nàng dâu', 'ông bà và tuổi già', 'sự hiếu thảo'] },
    { name: 'Tình yêu và hôn nhân', subs: ['chia tay', 'ngoại tình và phản bội', 'yêu thương đúng cách', 'chờ đợi và duyên số', 'sống chung và hiểu nhau'] },
    { name: 'Kinh doanh và tiền bạc', subs: ['làm giàu và lòng tham', 'thất bại và phá sản', 'chữ tín', 'chia sẻ và bố thí', 'nợ nần', 'đối tác và lòng tin', 'giàu mà không vui'] },
    { name: 'Sự nghiệp và công việc', subs: ['sếp và đồng nghiệp', 'bị đánh giá thấp', 'thăng tiến và danh vọng', 'mất việc', 'áp lực và kiệt sức'] },
    { name: 'Các mối quan hệ và xã hội', subs: ['bạn bè', 'bị chê bai, nói xấu', 'kẻ thù và người làm tổn thương mình', 'ơn nghĩa', 'lời nói và sự im lặng', 'nhẫn nhịn'] },
    { name: 'Nhân quả và nghiệp', subs: ['gieo gì gặt nấy', 'phước đức', 'nghiệp từ lời nói', 'làm ơn mắc oán', 'sát sinh và lòng từ bi'] },
    { name: 'Cuộc sống thường ngày', subs: ['một ngày bình thường', 'công việc nhà', 'giao thông và chuyện nhỏ', 'mạng xã hội', 'tiêu dùng và nhu cầu', 'thời gian'] },
    { name: 'Ý nghĩa cuộc sống', subs: ['hạnh phúc là gì', 'mục đích sống', 'thành công và đủ đầy', 'sinh lão bệnh tử', 'tuổi trẻ và tuổi già'] },
    { name: 'Tu tập và thực hành', subs: ['thiền', 'niệm Phật và tụng kinh', 'giữ giới', 'nhẫn nhục', 'bố thí và cúng dường', 'tìm thầy và học đạo'] },
  ],
  ratio: '16:9',
  brief: [
    'Kênh kể những lời Phật dạy và câu chuyện nhà Phật, giúp người xem bình tâm và áp dụng vào đời sống hằng ngày.',
    'Giọng văn: điềm đạm, ấm áp, chậm rãi như người bạn lớn tuổi sẻ chia; xưng "chúng ta" hoặc gọi "bạn". Câu ngắn, dễ nghe, dễ hiểu.',
    'Cấu trúc: (1) mở bằng một nỗi khổ hay câu hỏi mà ai cũng từng gặp; (2) dẫn lời Phật dạy hoặc một tích truyện ngắn; (3) giải thích bằng ví dụ đời thường; (4) nêu cách làm cụ thể; (5) kết bằng một câu đọng lại, nhẹ nhàng, không kêu gọi dồn dập.',
    'Tránh: thuật ngữ khó mà không giải thích; bịa trích dẫn kinh điển hay gán tên kinh cụ thể khi không chắc (nếu không chắc thì nói chung "Phật dạy rằng"); khẳng định chữa bệnh, bói toán, mê tín; chê bai tôn giáo khác; bán hàng.',
  ].join('\n'),
  skillId: '',
  seconds: 90,
  perScene: 12,
  voiceId: '',
  voiceSpeed: 1,
  styleId: 'dien-anh-tam-linh',
  style: '',
  styleRefs: [],
  characters: [
    { name: 'Đức Phật', look: 'A serene Buddha figure: shaven head with a small ushnisha, long earlobes, gentle half-closed eyes, soft smile, simple saffron-orange robe draped over the left shoulder, calm upright posture, warm golden skin tone.', refs: [] },
    { name: 'Người tìm đạo', look: 'A young Vietnamese layperson in their late twenties: short black hair, kind tired eyes, plain cream linen shirt and dark trousers, slim build, humble gentle expression.', refs: [] },
  ],
  lead: 'Người tìm đạo',
  avoid: 'text, letters, logos, watermarks, modern objects, distorted faces or hands',
  motion: true,
  transition: 'fade',
  subtitles: true,
  musicId: '',
};

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const fileOf = (id) => {
  if (!/^[a-z0-9-]{1,60}$/.test(id)) throw new HttpError(400, 'Mã chủ đề không hợp lệ');
  return path.join(DIR, `${id}.json`);
};
export const refsDir = (id) => { fileOf(id); return path.join(DIR, `${id}.refs`); };

export function refFile(id, name) {
  if (!REF.test(name)) throw new HttpError(400, 'Tên ảnh mẫu không hợp lệ');
  const file = path.join(refsDir(id), name);
  if (!fs.existsSync(file)) throw new HttpError(404, 'Không có ảnh mẫu này');
  return file;
}

const text = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const number = (v, fallback, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

// Chỉ giữ ảnh mẫu còn tồn tại trong thư mục của chủ đề.
const refs = (id, list) => (Array.isArray(list) ? list : []).filter((f) => typeof f === 'string' && REF.test(f) && fs.existsSync(path.join(refsDir(id), f))).slice(0, 4);

export function clean(id, input) {
  const characters = (Array.isArray(input.characters) ? input.characters : []).slice(0, MAX_CHARACTERS)
    .map((c) => ({ name: text(c?.name, 60), look: text(c?.look, 900), refs: refs(id, c?.refs), voiceId: text(c?.voiceId, 200) }))
    .filter((c) => c.name);
  return {
    id,
    name: text(input.name, 60) || 'Chủ đề mới',
    ratio: RATIOS.includes(input.ratio) ? input.ratio : '16:9',
    brief: text(input.brief, 4000),
    skillId: text(input.skillId, 120),
    seconds: Math.round(number(input.seconds, 90, 10, 900)),
    perScene: Math.round(number(input.perScene, 12, 2, 30)),
    voiceId: text(input.voiceId, 200),
    voiceSpeed: Math.round(number(input.voiceSpeed, 1, 0.7, 2) * 100) / 100,
    styleId: text(input.styleId, 60),
    style: text(input.style, 1500),
    styleRefs: refs(id, input.styleRefs),
    characters,
    // Nhân vật chính mặc định cho video mới: người dùng chọn gần nhất ở bước 1.
    lead: characters.some((c) => c.name === input.lead) ? input.lead : '',
    avoid: text(input.avoid, 500),
    // Các chủ đề ý tưởng người dùng tự thêm; AI chỉ gợi ý ý tưởng trong các chủ đề này.
    areas: (Array.isArray(input.areas) ? input.areas : []).slice(0, 30)
      .map((a) => ({ name: text(a?.name, 80), subs: (Array.isArray(a?.subs) ? a.subs : []).map((x) => text(x, 120)).filter(Boolean).slice(0, 12) }))
      .filter((a) => a.name)
      .map((a) => ({ ...a, subs: a.subs.length ? a.subs : [a.name] })),
    motion: input.motion !== false,
    transition: TRANSITIONS.includes(input.transition) ? input.transition : 'fade',
    subtitles: input.subtitles !== false,
    musicId: text(input.musicId, 40),
  };
}

function ensureSeed() {
  fs.mkdirSync(DIR, { recursive: true });
  if (!fs.readdirSync(DIR).some((f) => f.endsWith('.json'))) writeJson(fileOf('bai-hoc-phat-day'), clean('bai-hoc-phat-day', SEED));
}

export function list() {
  ensureSeed();
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
    .map((f) => readJson(path.join(DIR, f), null)).filter(Boolean)
    .map((t) => clean(t.id, t));
}

export function get(id) {
  ensureSeed();
  const theme = readJson(fileOf(id), null);
  if (!theme) throw new HttpError(404, 'Không tìm thấy chủ đề này');
  return clean(id, theme);
}

export function save(input) {
  ensureSeed();
  let id = input.id;
  if (id) {
    fileOf(id);
    if (!fs.existsSync(fileOf(id))) throw new HttpError(404, 'Không tìm thấy chủ đề này');
  } else {
    id = slug(text(input.name, 60)) || newId();
    while (fs.existsSync(fileOf(id))) id = `${slug(text(input.name, 60)) || 'chu-de'}-${newId().slice(0, 4)}`;
  }
  // Giao diện không sửa mảng ý tưởng, nên nếu không gửi lên thì giữ nguyên bản đã lưu.
  if (input.areas === undefined) input = { ...input, areas: readJson(fileOf(id), null)?.areas };
  // Nhân vật chính mặc định chỉ đổi qua setLead, để màn hình đang giữ bản chủ đề cũ không ghi đè lựa chọn mới.
  const theme = clean(id, { ...input, lead: readJson(fileOf(id), null)?.lead });
  writeJson(fileOf(id), theme);
  // Ảnh mẫu không còn được dùng thì xóa cho nhẹ.
  const used = new Set([...theme.styleRefs, ...theme.characters.flatMap((c) => c.refs)]);
  if (fs.existsSync(refsDir(id))) for (const f of fs.readdirSync(refsDir(id))) if (!used.has(f)) fs.rmSync(path.join(refsDir(id), f), { force: true });
  return theme;
}

export function setLead(id, name) {
  writeJson(fileOf(id), { ...get(id), lead: name });
}

export function remove(id) {
  fileOf(id);
  fs.rmSync(fileOf(id), { force: true });
  fs.rmSync(refsDir(id), { recursive: true, force: true });
}

export async function addRef(id, name, bytes) {
  get(id);
  const ext = path.extname(String(name)).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) throw new HttpError(400, 'Ảnh mẫu phải là PNG, JPG hoặc WEBP');
  if (bytes.length > 8e6) throw new HttpError(400, 'Ảnh mẫu tối đa 8 MB');
  const dir = refsDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const file = `${newId()}${ext}`;
  fs.writeFileSync(path.join(dir, file), bytes);
  return { file };
}
