import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.TOOL_DATA_DIR || path.join(ROOT, 'data');
export const PROJECTS = path.join(DATA, 'projects');
export const SKILLS = path.join(DATA, 'skills');
export const EXPORTS = process.env.TOOL_DATA_DIR ? path.join(DATA, 'exports') : path.join(ROOT, 'exports');
for (const d of [PROJECTS, SKILLS, EXPORTS]) fs.mkdirSync(d, { recursive: true });
// Skill sống trong thư mục dữ liệu riêng của người dùng, không phải thư mục cài đặt, để bản cập nhật
// không ghi đè skill họ đã sửa. Lần đầu chạy: chép các skill mẫu đi kèm phần mềm làm điểm bắt đầu.
{
  const seed = path.join(ROOT, 'skills');
  if (!fs.readdirSync(SKILLS).length && fs.existsSync(seed)) {
    for (const f of fs.readdirSync(seed)) fs.copyFileSync(path.join(seed, f), path.join(SKILLS, f));
  }
}

export const newId = () => crypto.randomBytes(6).toString('hex');

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJson(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

const SETTINGS_FILE = path.join(DATA, 'settings.json');
const DEFAULTS = {
  provider: 'deepseek',
  deepseekKey: '',
  deepseekModel: 'deepseek-chat',
  claudeModel: '',
  codexModel: '',
  voiceUrl: 'http://127.0.0.1:3900',
  voiceKey: '',
  chocodeKey: '',
  museProxy: '', // proxy chỉ dùng cho trình duyệt Muse
  museOwn: '', // 'on': Muse chạy trình duyệt riêng để cài extension VPN
  voiceId: 'vn:Adam',
  closeStudio: 'on', // đóng phần mềm thì tắt luôn VoiceStudio
};
export const getSettings = () => ({ ...DEFAULTS, ...readJson(SETTINGS_FILE, {}) });
export function saveSettings(patch) {
  const next = getSettings();
  for (const key of Object.keys(DEFAULTS)) {
    if (typeof patch[key] === 'string') next[key] = patch[key].trim();
  }
  writeJson(SETTINGS_FILE, next);
  return next;
}
// Không bao giờ gửi key đầy đủ ra giao diện.
export function publicSettings() {
  const { deepseekKey, voiceKey, chocodeKey, museProxy, ...rest } = getSettings();
  const mask = (k) => (k ? '••••' + k.slice(-4) : '');
  return { ...rest, deepseekKeyMask: mask(deepseekKey), voiceKeyMask: mask(voiceKey), chocodeKeyMask: mask(chocodeKey), museProxyMask: museProxy.replace(/^.*@/, '').replace(/^(?:\w+:\/\/)?([^:]+:\d+).*$/, '$1') };
}

export function projectDir(id) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new HttpError(400, 'Mã dự án không hợp lệ');
  const dir = path.join(PROJECTS, id);
  if (!fs.existsSync(dir)) throw new HttpError(404, 'Không tìm thấy dự án');
  return dir;
}
export function listProjects() {
  return fs.readdirSync(PROJECTS)
    .map((id) => readJson(path.join(PROJECTS, id, 'project.json'), null))
    .filter(Boolean)
    .map(({ id, name, ratio, updatedAt }) => ({ id, name, ratio, updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
export function createProject(name, ratio) {
  const id = newId();
  fs.mkdirSync(path.join(PROJECTS, id, 'media'), { recursive: true });
  const project = { id, name: name || 'Dự án mới', ratio: ratio || '9:16', clips: [], script: '', updatedAt: Date.now() };
  writeJson(path.join(PROJECTS, id, 'project.json'), project);
  writeJson(path.join(PROJECTS, id, 'media.json'), []);
  return project;
}
export function getProject(id) {
  const dir = projectDir(id);
  return { ...readJson(path.join(dir, 'project.json'), {}), media: listMedia(id) };
}
export function saveProject(id, body) {
  const dir = projectDir(id);
  const old = readJson(path.join(dir, 'project.json'), {});
  const { name, ratio, clips, script, voiceText, overlays, subRows, voiceRows, mutedTracks, topic, notes, sourceMode, links, platform, post, skillId, provider, voiceId, voiceSpeed, seconds } = body;
  const next = { ...old, id, updatedAt: Date.now() };
  if (typeof name === 'string') next.name = name.slice(0, 120);
  if (['9:16', '16:9', '1:1'].includes(ratio)) next.ratio = ratio;
  if (Array.isArray(clips)) next.clips = clips;
  if (Number.isInteger(overlays) && overlays >= 1 && overlays <= 8) next.overlays = overlays;
  if (Number.isInteger(subRows) && subRows >= 1 && subRows <= 8) next.subRows = subRows;
  if (Number.isInteger(voiceRows) && voiceRows >= 1 && voiceRows <= 4) next.voiceRows = voiceRows;
  if (Array.isArray(mutedTracks)) next.mutedTracks = mutedTracks.filter((t) => ['sound', 'music'].includes(t) || /^voice[2-4]?$/.test(t));
  if (typeof script === 'string') next.script = script;
  if (typeof topic === 'string') next.topic = topic;
  if (typeof platform === 'string') next.platform = platform.slice(0, 20);
  if (post && typeof post === 'object' && JSON.stringify(post).length < 30000) next.post = post;
  if (typeof notes === 'string') next.notes = notes;
  if (['text', 'links'].includes(sourceMode)) next.sourceMode = sourceMode;
  if (Array.isArray(links)) next.links = links.filter((l) => typeof l === 'string').slice(0, 5);
  if (typeof voiceText === 'string') next.voiceText = voiceText;
  if (typeof skillId === 'string') next.skillId = skillId.slice(0, 120);
  if (['deepseek', 'claude', 'codex'].includes(provider)) next.provider = provider;
  if (typeof voiceId === 'string') next.voiceId = voiceId.slice(0, 200);
  if (Number.isFinite(voiceSpeed)) next.voiceSpeed = voiceSpeed;
  if (Number.isFinite(seconds)) next.seconds = seconds;
  writeJson(path.join(dir, 'project.json'), next);
}
export const listMedia = (id) => readJson(path.join(projectDir(id), 'media.json'), []);
export function putMedia(id, media) {
  const list = listMedia(id);
  const i = list.findIndex((m) => m.id === media.id);
  if (i >= 0) list[i] = media; else list.push(media);
  writeJson(path.join(projectDir(id), 'media.json'), list);
}
export function removeMedia(id, mediaId) {
  const list = listMedia(id);
  const media = list.find((m) => m.id === mediaId);
  if (!media) return;
  for (const f of [media.file, media.proxy, media.thumb, media.wave]) {
    if (f) fs.rmSync(path.join(projectDir(id), 'media', f), { force: true });
  }
  writeJson(path.join(projectDir(id), 'media.json'), list.filter((m) => m.id !== mediaId));
}
