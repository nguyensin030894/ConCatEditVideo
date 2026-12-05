// Kết nối VoiceStudio (https://github.com/debpalash/voicestudio) qua API chạy trên máy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpError, getSettings, newId } from './store.js';
import * as vieneu from './vieneu.js';

async function call(pathname, init = {}, timeout = 600000) {
  const { voiceUrl, voiceKey } = getSettings();
  const headers = { ...init.headers };
  if (voiceKey) headers.Authorization = `Bearer ${voiceKey}`;
  let res;
  try {
    res = await fetch(voiceUrl.replace(/\/+$/, '') + pathname, { ...init, headers, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    if (e.name === 'TimeoutError') throw new HttpError(504, 'VoiceStudio phản hồi quá lâu');
    throw new HttpError(502, `Không kết nối được VoiceStudio tại ${voiceUrl}. Hãy mở app VoiceStudio rồi thử lại.`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let detail = body;
    try { const j = JSON.parse(body); detail = j.detail || j.error || body; } catch { /* giữ nguyên */ }
    if (detail?.code === 'model_licence_required') {
      const models = (detail.models || []).map((m) => m.repo_id).join(', ');
      throw new HttpError(403, `VoiceStudio chưa cho đọc vì bạn chưa chấp nhận giấy phép model. Mở app VoiceStudio → Model Catalogue, đọc và chấp nhận giấy phép của: ${models}. Sau đó thử lại.`);
    }
    detail = detail?.message || detail;
    throw new HttpError(502, `VoiceStudio báo lỗi ${res.status}: ${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300)}`);
  }
  return res;
}

const getJson = async (pathname) => (await call(pathname, {}, 30000)).json();

/* ---------- Danh sách giọng ---------- */
// Giọng Việt VieNeu (có Adam) đứng đầu, sau đó tới giọng của VoiceStudio.
// Đánh dấu hồ sơ giọng do tool này tạo từ mẫu VoiceStudio, để lần sau dùng lại.
const MARK = 'tooledit:';

const WORDS = {
  male: 'nam', female: 'nữ', child: 'trẻ em', teenager: 'thiếu niên', 'young adult': 'trẻ', 'middle-aged': 'trung niên', elderly: 'lớn tuổi',
  'very low pitch': 'rất trầm', 'low pitch': 'trầm', 'moderate pitch': 'vừa', 'high pitch': 'cao', 'very high pitch': 'rất cao', whisper: 'thì thầm',
  'american accent': 'Mỹ', 'british accent': 'Anh', 'australian accent': 'Úc', 'canadian accent': 'Canada', 'indian accent': 'Ấn',
};
const describe = (a) => String(a.instruct || '').split(',').map((w) => WORDS[w.trim()] || w.trim()).join(', ');

async function studioVoices() {
  const profiles = await getJson('/profiles');
  const featured = await getJson('/archetypes?featured=true&limit=200').then((r) => r.items || [], () => []);
  const saved = 'Giọng đã lưu trong VoiceStudio';
  const voices = profiles.filter((p) => !p.personality?.startsWith(MARK)).map((p) => ({ id: p.id, name: p.name, group: saved }));
  voices.push({ id: 'default', name: 'Mặc định của VoiceStudio', group: saved });
  for (const a of featured) {
    const english = a.language === 'English';
    voices.push({ id: `arch:${a.id}`, name: `${a.name} · ${english ? '' : `${a.language}, `}${describe(a)}`, group: english ? 'Mẫu VoiceStudio tiếng Anh' : 'Mẫu VoiceStudio ngôn ngữ khác' });
  }
  return voices;
}

// Kiểm tra nhanh để báo trên giao diện; không quăng lỗi, chỉ trả biết có dùng được giọng nào không.
export async function engines() {
  const voiceStudio = await call('/profiles', {}, 4000).then(() => true, () => false);
  return { vieneu: vieneu.isAvailable(), voiceStudio };
}

export async function listVoices() {
  const local = vieneu.listVoices();
  try {
    return { voices: [...local, ...await studioVoices()] };
  } catch (e) {
    // VoiceStudio chưa mở thì vẫn dùng được giọng Việt.
    if (!local.length) throw e;
    return { voices: local, warning: e.message };
  }
}

// Mẫu giọng chỉ là công thức. Lần đầu dùng: lấy đoạn đọc mẫu của nó làm giọng tham chiếu,
// để mọi câu sau đó đều ra cùng một chất giọng.
async function createFromSample(archetypeId) {
  const base = `/archetypes/${encodeURIComponent(archetypeId)}`;
  const sample = await getJson(base);
  const res = await call(`${base}/preview`);
  const type = res.headers.get('content-type') || '';
  if (!type.startsWith('audio/')) throw new HttpError(502, 'VoiceStudio chưa tạo được đoạn mẫu của giọng này, hãy thử lại sau ít phút');
  const form = new FormData();
  form.append('name', sample.name);
  form.append('kind', 'clone');
  form.append('ref_text', sample.sample_script || '');
  form.append('personality', MARK + archetypeId);
  form.append('ref_audio', new Blob([await res.arrayBuffer()]), type.includes('mpeg') ? 'sample.mp3' : 'sample.wav');
  return (await (await call('/profiles', { method: 'POST', body: form })).json()).id;
}

const creating = new Map();

async function resolveVoice(voiceId) {
  if (!voiceId.startsWith('arch:')) return voiceId;
  const archetypeId = voiceId.slice(5);
  if (!creating.has(voiceId)) {
    creating.set(voiceId, (async () => {
      const found = (await getJson('/profiles')).find((p) => p.personality === MARK + archetypeId);
      return found?.id || createFromSample(archetypeId);
    })().finally(() => creating.delete(voiceId)));
  }
  return creating.get(voiceId);
}

/* ---------- Đọc chữ thành tiếng ---------- */
const VIETNAMESE = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;

export async function speak(text, voiceId) {
  const input = String(text || '').normalize('NFC').trim();
  if (!input) throw new HttpError(400, 'Chưa có nội dung để đọc');
  if (input.length > 4096) throw new HttpError(400, 'Mỗi câu tối đa 4096 ký tự, hãy xuống dòng để chia nhỏ');
  const chosen = !voiceId || voiceId === 'adam' ? 'vn:Adam' : voiceId;
  if (vieneu.isVieneu(chosen)) return vieneu.speak(input, chosen);
  const request = { model: 'omnivoice', input, voice: await resolveVoice(chosen), response_format: 'mp3' };
  if (VIETNAMESE.test(input)) request.language = 'vi';
  const res = await call('/v1/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
  const audio = Buffer.from(await res.arrayBuffer());
  if (!audio.length) throw new HttpError(502, 'VoiceStudio trả về file rỗng');
  return audio;
}

export const removeVoice = (id) => vieneu.removeVoice(id);

export async function cloneVoice(name, filename, bytes) {
  // Có VieNeu thì dùng nó vì đọc tiếng Việt tốt hơn; không thì nhân bản bằng VoiceStudio.
  if (vieneu.isAvailable()) {
    const tmp = path.join(os.tmpdir(), `sample-${newId()}${path.extname(filename).replace(/[^.\w]/g, '')}`);
    fs.writeFileSync(tmp, bytes);
    try {
      return await vieneu.addVoice(name, tmp);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  const form = new FormData();
  form.append('name', name);
  form.append('kind', 'clone');
  form.append('ref_audio', new Blob([bytes]), filename);
  const { id } = await (await call('/profiles', { method: 'POST', body: form })).json();
  return id;
}
