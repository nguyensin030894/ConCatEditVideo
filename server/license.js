// Khóa kích hoạt theo máy: mỗi bản cài cần một khóa do người phát hành cấp, gắn với một máy duy nhất.
// Khóa được ký bằng khóa riêng mà chỉ người phát hành giữ (không có trong mã nguồn này);
// máy chỉ cần khóa công khai bên dưới để kiểm tra chữ ký, không thể tự cấp khóa mới cho máy khác.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { DATA, HttpError, readJson, writeJson } from './store.js';
import path from 'node:path';

// Khóa công khai của ConCatEditVideo. Thay bằng khóa công khai của bạn khi đóng gói cho cộng đồng riêng
// (xem công cụ cấp khóa đi kèm, mục "Tạo cặp khóa mới").
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtMbAbW2PD1rqd/i8pyRt
PhZ8K0hwHqKqvx9dtuHdOCz/0HrCff6yPEwpqOic9pKyaJZlsv4mk/nt+u3+L84N
phPya2bCJ6mNvW+VChh2VzQqxb+mu6jLDnczl09RfZ3JyCP9U9Yfe7AsS8Tpi5/F
F32a0EwgfpWyirnDQmPrKkUXw/TuXCkHBsqLSYr0ZxbFbDc1hYZI4/wnnEYdoarZ
5uZaXas870gWDNPKFoGk/MWTaC6qDBzSbHpaeGlfx+lvBqbEwoHqWymex6pMr2Sh
XG5jMIAsm6wfm/XbwC9s1a+aAppFsdtWfKuEUD5jM4aNFSQOeq5etlmKKnshKIVj
0QIDAQAB
-----END PUBLIC KEY-----
`;

const FILE = path.join(DATA, 'license.json');

// Định danh máy: Machine GUID của Windows, không đổi trừ khi cài lại Windows. Không cần quyền quản trị để đọc.
function rawId() {
  try {
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true, encoding: 'utf8' });
    const m = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-f-]{36})/i);
    if (m) return m[1];
  } catch { /* máy không phải Windows hoặc bị chặn đọc: dùng mã dự phòng */ }
  return `host:${os.hostname()}`;
}

// Mã máy hiển thị cho người dùng: rút gọn còn 16 ký tự hex, đủ để tránh trùng giữa các máy thật.
// Đọc registry tốn một tiến trình con nên chỉ làm một lần, dùng lại cho các lần kiểm tra sau (mỗi yêu cầu API đều kiểm tra).
let cached = '';
export function machineCode() {
  cached ||= crypto.createHash('sha256').update(rawId()).digest('hex').slice(0, 16);
  return cached;
}
export const formatCode = (code) => (code.match(/.{1,4}/g) || []).join('-').toUpperCase();

function verifyKey(key, code) {
  const [m, sig] = String(key || '').trim().split('.');
  if (!m || !sig) return false;
  try {
    if (Buffer.from(m, 'base64url').toString('utf8') !== code) return false;
    return crypto.verify('sha256', Buffer.from(code), PUBLIC_KEY, Buffer.from(sig, 'base64url'));
  } catch { return false; }
}

export function status() {
  const code = machineCode();
  const saved = readJson(FILE, null);
  return { licensed: !!(saved && verifyKey(saved.key, code)), machineCode: formatCode(code) };
}

export function activate(key) {
  if (!verifyKey(key, machineCode())) throw new HttpError(400, 'Khóa không hợp lệ cho máy này. Kiểm tra lại mã máy đã gửi và khóa đã dán, không thừa thiếu khoảng trắng.');
  writeJson(FILE, { key: String(key).trim(), activatedAt: new Date().toISOString() });
  return { licensed: true };
}

// Đường dẫn API được dùng dù chưa kích hoạt: để xem trạng thái, kích hoạt, và luôn cập nhật được bản mới.
const FREE = ['/api/license', '/api/version', '/api/update'];
export const openWithoutLicense = (pathname) => FREE.includes(pathname);
