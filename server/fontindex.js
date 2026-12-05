// Tìm các font Việt hóa đã cài trên máy: chỉ nhận font có đủ mọi chữ tiếng Việt.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const LOWER = 'aàáảãạăằắẳẵặâầấẩẫậbcdđeèéẻẽẹêềếểễệghiìíỉĩịklmnoòóỏõọôồốổỗộơờớởỡợpqrstuùúủũụưừứửữựvxyỳýỷỹỵ';
const NEEDED = [...new Set(LOWER + LOWER.toLocaleUpperCase('vi'))].map((c) => c.codePointAt(0));

// Các font này giao diện đã dùng thẳng của Windows nên không liệt kê lại.
const BUILTIN = new Set(['Segoe UI', 'Segoe UI Black', 'Arial', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Palatino Linotype', 'Tahoma', 'Times New Roman', 'Verdana']);

const DIRS = process.platform === 'win32'
  ? [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'), path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts')]
  : [];

// Trả về hàm cho biết font có hình cho một mã chữ hay không.
function charMap(cmap) {
  const tables = [];
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const at = 4 + i * 8;
    const platform = cmap.readUInt16BE(at);
    const encoding = cmap.readUInt16BE(at + 2);
    const offset = cmap.readUInt32BE(at + 4);
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) tables.push({ offset, format: cmap.readUInt16BE(offset) });
  }
  const wide = tables.find((t) => t.format === 12);
  if (wide) {
    const groups = [];
    for (let i = 0; i < cmap.readUInt32BE(wide.offset + 12); i++) {
      const at = wide.offset + 16 + i * 12;
      groups.push([cmap.readUInt32BE(at), cmap.readUInt32BE(at + 4)]);
    }
    return (c) => groups.some(([a, b]) => c >= a && c <= b);
  }
  const basic = tables.find((t) => t.format === 4);
  if (!basic) return () => false;
  const o = basic.offset;
  const size = cmap.readUInt16BE(o + 6);
  const ends = o + 14;
  const starts = ends + size + 2;
  const deltas = starts + size;
  const ranges = deltas + size;
  return (c) => {
    for (let i = 0; i < size; i += 2) {
      if (c > cmap.readUInt16BE(ends + i)) continue;
      const start = cmap.readUInt16BE(starts + i);
      if (c < start) return false;
      const delta = cmap.readUInt16BE(deltas + i);
      const range = cmap.readUInt16BE(ranges + i);
      if (!range) return ((c + delta) & 0xffff) !== 0;
      return cmap.readUInt16BE(ranges + i + range + (c - start) * 2) !== 0;
    }
    return false;
  };
}

function familyName(name) {
  const strings = name.readUInt16BE(4);
  let best = null;
  for (let i = 0; i < name.readUInt16BE(2); i++) {
    const at = 6 + i * 12;
    const platform = name.readUInt16BE(at);
    if (name.readUInt16BE(at + 6) !== 1 || (platform !== 3 && platform !== 1)) continue;
    const from = strings + name.readUInt16BE(at + 10);
    const bytes = Buffer.from(name.subarray(from, from + name.readUInt16BE(at + 8)));
    const text = (platform === 3 ? bytes.swap16().toString('utf16le') : bytes.toString('latin1')).replaceAll('\0', '').trim();
    const score = platform === 3 ? (name.readUInt16BE(at + 4) === 0x409 ? 3 : 2) : 1;
    if (text && (!best || score > best.score)) best = { text, score };
  }
  return best?.text;
}

// Đọc phần cần thiết của file .ttf / .otf; read(vị trí, độ dài) trả về Buffer.
function inspect(read) {
  const head = read(0, 12);
  if (![0x00010000, 0x4f54544f, 0x74727565].includes(head.readUInt32BE(0))) return null;
  const records = read(12, head.readUInt16BE(4) * 16);
  const table = (tag) => {
    for (let at = 0; at < records.length; at += 16) {
      if (records.toString('latin1', at, at + 4) === tag) return read(records.readUInt32BE(at + 8), records.readUInt32BE(at + 12));
    }
    return null;
  };
  const cmap = table('cmap');
  const name = table('name');
  if (!cmap || !name) return null;
  const has = charMap(cmap);
  const os2 = table('OS/2');
  let weight = os2?.readUInt16BE(4) || 400;
  if (weight < 10) weight *= 100;
  return {
    name: familyName(name),
    vietnamese: NEEDED.every(has),
    weight: Math.min(900, Math.max(100, weight)),
    italic: !!(os2 && os2.length > 63 && os2.readUInt16BE(62) & 1),
  };
}

function inspectFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    return inspect((at, length) => {
      if (at + length > size) throw new Error('File font hỏng');
      const out = Buffer.alloc(length);
      fs.readSync(fd, out, 0, length, at);
      return out;
    });
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

export function inspectBytes(bytes) {
  try {
    return inspect((at, length) => {
      if (at + length > bytes.length) throw new Error('File font hỏng');
      return bytes.subarray(at, at + length);
    });
  } catch {
    return null;
  }
}

let cache = null;
function scan() {
  if (cache) return cache;
  const families = new Map();
  const files = new Map();
  for (const dir of DIRS) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const file of names.filter((f) => /\.(ttf|otf)$/i.test(f))) {
      const full = path.join(dir, file);
      const font = inspectFile(full);
      if (!font?.vietnamese || !font.name || BUILTIN.has(font.name) || /["\\]/.test(font.name)) continue;
      const faces = families.get(font.name) || [];
      families.set(font.name, faces);
      if (faces.some((f) => f.weight === font.weight && f.italic === font.italic)) continue;
      const id = crypto.createHash('sha1').update(full).digest('hex').slice(0, 16);
      files.set(id, full);
      faces.push({ id, weight: font.weight, italic: font.italic });
    }
  }
  const list = [...families].map(([name, faces]) => ({ name, faces })).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  cache = { list, files };
  return cache;
}

export const systemFonts = () => scan().list;
export const systemFontFile = (id) => scan().files.get(id);
