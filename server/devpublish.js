// Dành riêng cho máy phát triển (có thư mục .git): đẩy code hiện tại lên GitHub bằng một nút,
// không cần tự gõ lệnh git. Máy người dùng cộng đồng tải về từ ZIP nên không có .git, nút này tự ẩn.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, HttpError } from './store.js';

const run = promisify(execFile);
// winget vừa cài git thì tiến trình Node đang chạy có thể chưa thấy PATH mới, nên thử thêm đường dẫn mặc định.
const GIT_CANDIDATES = ['git', 'C:\\Program Files\\Git\\cmd\\git.exe'];

async function git(args, options) {
  let lastErr;
  for (const exe of GIT_CANDIDATES) {
    try {
      return await run(exe, args, { cwd: ROOT, windowsHide: true, maxBuffer: 1e7, ...options });
    } catch (e) {
      if (e.code === 'ENOENT') { lastErr = e; continue; } // thử đường dẫn kế tiếp
      throw e;
    }
  }
  throw lastErr;
}

export const isDev = () => fs.existsSync(path.join(ROOT, '.git'));
export function status() {
  return { enabled: isDev() };
}

// package.json đang nằm trên nhánh main của GitHub, lấy bằng git nên không bị trễ bộ nhớ đệm như file raw.
export async function remotePackage() {
  try {
    await git(['fetch', '--quiet', 'origin', 'main'], { timeout: 8000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    return JSON.parse((await git(['show', 'FETCH_HEAD:package.json'])).stdout);
  } catch { return null; }
}

const readPackage = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const writePackage = (pkg) => fs.writeFileSync(path.join(ROOT, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

function bumpVersion(v) {
  const parts = String(v).split('.').map((n) => parseInt(n, 10) || 0);
  parts[2] = (parts[2] || 0) + 1;
  return parts.join('.');
}

// Chặn đẩy nhầm file nghi là bí mật (key, .env...) chưa được thêm vào .gitignore.
const RISKY = /\.(pem|key|env)$|secret|credential|password|api[-_]?key/i;
async function riskyFiles() {
  const { stdout } = await git(['status', '--porcelain']);
  return stdout.split('\n').map((l) => l.slice(3).trim()).filter((f) => f && RISKY.test(f));
}

export async function publish(note) {
  if (!isDev()) throw new HttpError(400, 'Thư mục này không có Git, không đẩy lên GitHub được.');
  const risky = await riskyFiles().catch((e) => { throw new HttpError(500, `Không đọc được trạng thái Git: ${String(e.stderr || e.message).slice(0, 200)}`); });
  if (risky.length) throw new HttpError(400, `Có file nghi là bí mật chưa được bỏ qua: ${risky.join(', ')}. Kiểm tra lại (thêm vào .gitignore nếu đúng là bí mật) rồi thử lại.`);

  const pkg = readPackage();
  const published = (await remotePackage())?.version
    || await git(['show', 'origin/main:package.json']).then((r) => JSON.parse(r.stdout).version, () => null);
  // Số phiên bản đã được tăng lúc sửa phần mềm (cao hơn bản trên GitHub) thì đẩy đúng số đó, không tăng thêm.
  const raised = published && pkg.version.localeCompare(published, undefined, { numeric: true }) > 0;
  if (!raised) pkg.version = bumpVersion(pkg.version);
  const typed = String(note || '').trim();
    const tag = /^v\d+(\.\d+)*: /;
  const line = (typed || (raised && pkg.releaseNotes?.[0]) || `Cập nhật v${pkg.version}`).replace(tag, '');
  if (typed || !raised) pkg.releaseNotes = [`v${pkg.version}: ${line}`, ...(pkg.releaseNotes || [])].slice(0, 80);
  writePackage(pkg);

  try {
    await git(['add', '-A']);
    // Lần trước đã commit nhưng đẩy lỗi thì không còn gì để commit, chỉ cần đẩy lại.
    if ((await git(['status', '--porcelain'])).stdout.trim()) await git(['commit', '-m', `v${pkg.version}: ${line}`]);
    await git(['push']);
  } catch (e) {
    throw new HttpError(500, `Đẩy lên GitHub thất bại: ${String(e.stderr || e.message).slice(0, 300)}`);
  }
  return { version: pkg.version };
}
