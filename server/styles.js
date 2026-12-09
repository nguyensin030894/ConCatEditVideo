// Thư viện phong cách video (VD "Điện ảnh tâm linh"): mô tả nét vẽ, ánh sáng, màu sắc... và ảnh mẫu.
// Chọn phong cách ở bước Thiết lập thì mọi ảnh của video đều được vẽ đúng theo phong cách này.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, HttpError, newId, readJson, writeJson } from './store.js';

const DIR = path.join(DATA, 'styles');
const REF = /^[\w-]{1,60}\.(png|jpe?g|webp)$/i;
const FIELDS = ['art', 'lighting', 'palette', 'environment', 'mood', 'camera', 'avoid', 'pace', 'captions'];

export const SEED_ID = 'dien-anh-tam-linh';
const SEED = {
  name: 'Điện ảnh tâm linh',
  art: 'Spiritual Cinematic Realism, inspired by Buddhist philosophy and ancient Asian spiritual culture. Ultra-realistic cinematic photography, photorealistic characters, highly detailed textures, ancient Asian aesthetics, profound spiritual atmosphere, premium movie-quality composition, realistic human anatomy, natural facial expressions.',
  lighting: 'Warm golden-hour sunlight, volumetric light rays, soft spiritual glow, atmospheric mist, cinematic shadows, realistic light reflections, dramatic yet peaceful lighting.',
  palette: 'Warm gold, amber, earthy brown, saffron, deep forest green and soft cream. Rich cinematic color grading with natural contrast.',
  environment: 'Sacred Buddhist landscapes, ancient temples, Bodhi trees, lotus flowers, misty mountains, peaceful rivers and natural surroundings.',
  mood: 'Peaceful, sacred, contemplative, emotionally profound, compassionate and spiritually uplifting.',
  camera: 'Cinematic composition, realistic depth of field, layered foreground and background, professional film photography, highly detailed 8K visual aesthetic.',
  avoid: 'Text, subtitles, letters, logos, watermarks, cartoon style, anime, plastic-looking skin, distorted faces, deformed hands, unnatural body proportions, oversaturated colors and excessive fantasy effects.',
  refs: [],
};

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const fileOf = (id) => {
  if (!/^[a-z0-9-]{1,60}$/.test(id)) throw new HttpError(400, 'Mã phong cách không hợp lệ');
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
const refs = (id, list) => (Array.isArray(list) ? list : []).filter((f) => typeof f === 'string' && REF.test(f) && fs.existsSync(path.join(refsDir(id), f))).slice(0, 3);

export function clean(id, input) {
  return { id, name: text(input.name, 60) || 'Phong cách mới', ...Object.fromEntries(FIELDS.map((k) => [k, text(input[k], 800)])), shot: Math.min(30, Math.max(0, Number(input.shot) || 0)), refs: refs(id, input.refs) };
}

function ensureSeed() {
  fs.mkdirSync(DIR, { recursive: true });
  if (!fs.readdirSync(DIR).some((f) => f.endsWith('.json'))) writeJson(fileOf(SEED_ID), clean(SEED_ID, SEED));
}

export function list() {
  ensureSeed();
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
    .map((f) => readJson(path.join(DIR, f), null)).filter(Boolean).map((s) => clean(s.id, s));
}

export function find(id) {
  ensureSeed();
  const s = id && /^[a-z0-9-]{1,60}$/.test(id) ? readJson(fileOf(id), null) : null;
  return s ? clean(id, s) : null;
}

export function get(id) {
  const s = find(id);
  if (!s) throw new HttpError(404, 'Không tìm thấy phong cách này');
  return s;
}

export function save(input) {
  ensureSeed();
  let id = input.id;
  if (id) {
    if (!fs.existsSync(fileOf(id))) throw new HttpError(404, 'Không tìm thấy phong cách này');
  } else {
    const base = slug(text(input.name, 60)) || 'phong-cach';
    id = base;
    while (fs.existsSync(fileOf(id))) id = `${base}-${newId().slice(0, 4)}`;
  }
  const style = clean(id, input);
  writeJson(fileOf(id), style);
  if (fs.existsSync(refsDir(id))) for (const f of fs.readdirSync(refsDir(id))) if (!style.refs.includes(f)) fs.rmSync(path.join(refsDir(id), f), { force: true });
  return style;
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
  fs.mkdirSync(refsDir(id), { recursive: true });
  const file = `${newId()}${ext}`;
  fs.writeFileSync(path.join(refsDir(id), file), bytes);
  return { file };
}

// Đoạn mô tả phong cách đưa vào lời nhờ ChatGPT vẽ; theo đúng các mục của prompt mẫu.
export function describe(style) {
  const rows = [['Art style', 'art'], ['Lighting', 'lighting'], ['Color palette', 'palette'], ['Typical environment', 'environment'], ['Mood', 'mood'], ['Camera', 'camera']];
  return rows.filter(([, k]) => style[k]).map(([label, k]) => `${label}: ${style[k]}`).join(' ');
}
