// Font người dùng tải lên và ảnh chữ tạm dùng khi xuất video.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, HttpError } from './store.js';
import { inspectBytes } from './fontindex.js';

export const FONTS = path.join(DATA, 'fonts');
fs.mkdirSync(FONTS, { recursive: true });
const FONT_EXT = ['.ttf', '.otf'];

const fontName = (file) => path.basename(file, path.extname(file));
export const listFonts = () => fs.readdirSync(FONTS)
  .filter((f) => FONT_EXT.includes(path.extname(f).toLowerCase()))
  .map((file) => ({ file, name: fontName(file) }));

export function saveFont(original, bytes) {
  const ext = path.extname(original).toLowerCase();
  if (!FONT_EXT.includes(ext)) throw new HttpError(400, 'Chỉ nhận file .ttf, .otf');
  const font = inspectBytes(bytes);
  if (!font) throw new HttpError(400, 'Không đọc được file font này');
  if (!font.vietnamese) throw new HttpError(400, 'Font này không đủ dấu tiếng Việt, hãy chọn bản Việt hóa');
  const base = fontName(original).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'font';
  fs.writeFileSync(path.join(FONTS, base + ext), bytes);
  return { name: base, file: base + ext };
}

export function textDir(session) {
  if (!/^[a-z0-9]{8}$/.test(session || '')) throw new HttpError(400, 'Phiên chữ không hợp lệ');
  return path.join(os.tmpdir(), `tev-text-${session}`);
}
export function saveTextFrame(session, n, bytes) {
  if (!/^\d{1,6}$/.test(n)) throw new HttpError(400, 'Số khung không hợp lệ');
  if (bytes.readUInt32BE(0) !== 0x89504e47) throw new HttpError(400, 'Ảnh chữ không hợp lệ');
  const dir = textDir(session);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${Number(n)}.png`), bytes);
}
