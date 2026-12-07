// Danh sách tài khoản Google Flow để xoay vòng khi hết tín dụng. Mỗi tài khoản là một hồ sơ trình duyệt riêng
// (đăng nhập một lần); tài khoản chính dùng chung hồ sơ với ChatGPT/Muse. Chỉ lưu email và số tín dụng đọc được, không lưu mật khẩu.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, HttpError, newId, readJson, writeJson } from './store.js';

const FILE = path.join(DATA, 'flow-accounts.json');
const DIR = path.join(DATA, 'flow-profiles');
const MAIN_PORT = Number(process.env.TOOL_CDP_PORT) || 9333;

const read = () => { const d = readJson(FILE, {}); return { extra: d.extra || [], info: d.info || {} }; };

const view = (a, info) => {
  const i = { ...info[a.id] };
  // Đã qua giờ làm mới thì số tín dụng cũ không còn đúng: coi như chưa biết.
  if (i.refreshAt && Date.now() > i.refreshAt) { i.credits = null; i.refreshAt = 0; }
  return { ...a, email: i.email || '', credits: i.credits ?? null, refreshAt: i.refreshAt || 0, checkedAt: i.checkedAt || 0 };
};

export function all() {
  const d = read();
  const main = { id: 'main', name: 'Tài khoản 1', port: MAIN_PORT, profile: path.join(DATA, 'chatgpt-profile') };
  const extra = d.extra.map((a, i) => ({ id: a.id, name: `Tài khoản ${i + 2}`, port: a.port, profile: path.join(DIR, a.id) }));
  return [main, ...extra].map((a) => view(a, d.info));
}

export function get(id = 'main') {
  const a = all().find((x) => x.id === id);
  if (!a) throw new HttpError(404, 'Không tìm thấy tài khoản Flow này');
  return a;
}

export function add() {
  const d = read();
  if (d.extra.length >= 9) throw new HttpError(400, 'Tối đa 10 tài khoản Flow');
  const id = newId();
  const port = Math.max(MAIN_PORT + 10, ...d.extra.map((a) => a.port)) + 1;
  d.extra.push({ id, port });
  writeJson(FILE, d);
  return get(id);
}

export function remove(id) {
  const d = read();
  if (!d.extra.some((a) => a.id === id)) throw new HttpError(400, 'Không xóa được tài khoản này');
  d.extra = d.extra.filter((a) => a.id !== id);
  delete d.info[id];
  writeJson(FILE, d);
  // Hồ sơ trình duyệt giữ phiên đăng nhập của tài khoản đã bỏ.
  try { fs.rmSync(path.join(DIR, id), { recursive: true, force: true }); } catch { /* trình duyệt còn mở: để lại */ }
}

export function setInfo(id, patch) {
  const d = read();
  d.info[id] = { ...d.info[id], ...patch };
  writeJson(FILE, d);
}
