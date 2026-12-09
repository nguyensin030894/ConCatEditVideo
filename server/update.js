// Số phiên bản và cập nhật: file trong thư mục tool đổi thì máy chủ tự khởi động lại để nạp bản mới.
// Với bản cài từ GitHub (không ai sửa file tại chỗ): kiểm tra xem repo có bản mới hơn không, tải về và
// thay thế trước khi khởi động lại, để cộng đồng chỉ cần bấm nút Cập nhật, không cần tự tải thủ công.
import fs from 'node:fs';
import * as chatgpt from './chatgpt.js';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, HttpError } from './store.js';
import { isDev, remotePackage } from './devpublish.js';

const run = promisify(execFile);
const WATCHED = ['server', 'public'];
// Các mục được thay khi cập nhật từ GitHub. "data" và "skills" của người dùng không nằm trong danh sách này
// (skills sống trong thư mục dữ liệu riêng từ bản này, xem store.js) nên không bao giờ bị ghi đè.
const REPLACE = ['server', 'public', 'package.json', 'README.md', 'LICENSE.md', 'launch.vbs', 'Chay Tool.bat', 'icon.png', 'icon.ico', '.gitignore'];

const readPackage = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function sources() {
  const files = [path.join(ROOT, 'package.json')];
  for (const dir of WATCHED) {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true, recursive: true })) {
      if (entry.isFile() && !entry.parentPath.includes('__pycache__')) files.push(path.join(entry.parentPath, entry.name));
    }
  }
  return files.sort();
}

// Dấu vân tay của mã nguồn: đổi bất kỳ file nào là biết có bản mới (dùng khi dev sửa file tại chỗ).
function fingerprint() {
  const hash = crypto.createHash('sha1');
  for (const file of sources()) {
    const stat = fs.statSync(file);
    hash.update(`${file}|${stat.size}|${stat.mtimeMs}\n`);
  }
  return hash.digest('hex');
}

const running = { version: readPackage().version, fingerprint: fingerprint(), boot: crypto.randomUUID() };

/* ---------- Bản mới trên GitHub ---------- */
const repoName = () => String(readPackage().repo || '').trim();
const toNumbers = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
function isNewer(a, b) {
  const [x, y] = [toNumbers(a), toNumbers(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

async function fetchRemotePackage() {
  const repo = repoName();
  if (!repo) return null;
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${repo}/main/package.json`, { signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.json() : null;
  } catch { return null; } // không mạng hoặc GitHub chặn: coi như chưa biết có bản mới, không báo lỗi
}

// Máy phát triển hỏi thẳng repo bằng git (đúng ngay sau khi đẩy), tối đa 15 giây một lần.
// Máy cộng đồng không có git nên đọc file raw, tối đa 10 phút một lần dù giao diện hỏi trạng thái mỗi 20 giây.
let remoteCache = { at: 0, data: null };
async function cachedRemote() {
  const dev = isDev();
  if (Date.now() - remoteCache.at < (dev ? 15 * 1000 : 10 * 60 * 1000)) return remoteCache.data;
  remoteCache.at = Date.now();
  const data = (dev && await remotePackage()) || await fetchRemotePackage();
  if (data) remoteCache.data = data; // mất mạng thoáng qua thì giữ số đã biết
  return remoteCache.data;
}

// Gọi sau khi vừa đẩy lên GitHub để lần hỏi kế tiếp không dùng số cũ.
export const forgetRemote = () => { remoteCache.at = 0; };

// Lần đầu /api/version được gọi sau khi tiến trình khởi động (mở phần mềm lần đầu hoặc mở lại sau khi
// đóng): nếu có bản mới thì giao diện tự cập nhật ngay, không cần người dùng bấm nút.
let firstStatusCall = true;

const NOTE = /^v(\d+(?:\.\d+)*): ([\s\S]*)$/;
// Gom các ghi chú có gắn số bản ("v1.35.0: ...") thành từng phiên bản mới hơn bản đang chạy, mới nhất trước.
function historyOf(notes, from, to) {
  const map = new Map();
  for (const n of notes) {
    const m = NOTE.exec(n);
    if (!m || !isNewer(m[1], from) || isNewer(m[1], to)) continue;
    if (!map.has(m[1])) map.set(m[1], []);
    map.get(m[1]).push(m[2]);
  }
  return [...map].sort((a, b) => (isNewer(a[0], b[0]) ? -1 : 1)).map(([version, list]) => ({ version, notes: list }));
}

export async function status() {
  const freshBoot = firstStatusCall;
  firstStatusCall = false;
  let local;
  try {
    const next = readPackage();
    local = { version: next.version, notes: next.releaseNotes || [], changed: fingerprint() !== running.fingerprint };
  } catch {
    // Đang chép dở file thì coi như chưa có bản mới.
    local = { version: running.version, notes: [], changed: false };
  }
  const remote = await cachedRemote();
  const useRemote = remote && isNewer(remote.version, local.version);
  const latest = useRemote ? remote.version : local.version;
  const notes = useRemote ? (remote.releaseNotes || []) : local.notes;
  return {
    version: running.version, boot: running.boot,
    latest,
    notes: notes.map((n) => NOTE.exec(n)?.[2] ?? n),
    gptBlockedUntil: chatgpt.blockedUntil(),
    history: historyOf(notes, running.version, latest),
    available: Boolean(local.changed || useRemote),
    github: remote?.version || null, // bản trên GitHub, để máy phát triển so sánh nhanh với bản đang chạy
    freshBoot, // true ở lần kiểm tra đầu sau khi mở phần mềm: dùng để tự cập nhật, không cần người dùng bấm nút
  };
}

// Tải bản mới nhất của nhánh main về, giải nén, rồi thay các file của phần mềm (không đụng data/ hay skill người dùng đã lưu).
async function pullFromGitHub() {
  if (process.platform !== 'win32') throw new HttpError(500, 'Cập nhật qua GitHub hiện chỉ hỗ trợ Windows.');
  const repo = repoName();
  if (!repo) throw new HttpError(500, 'Chưa cấu hình repo GitHub trong package.json (trường "repo").');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tev-update-'));
  try {
    let res;
    try { res = await fetch(`https://github.com/${repo}/archive/refs/heads/main.zip`, { signal: AbortSignal.timeout(120000) }); }
    catch { throw new HttpError(502, 'Không tải được bản mới, kiểm tra lại mạng rồi thử lại.'); }
    if (!res.ok) throw new HttpError(502, `GitHub trả lỗi ${res.status} khi tải bản mới.`);
    const zipPath = path.join(tmp, 'src.zip');
    fs.writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()));
    try { await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${tmp}' -Force`]); }
    catch { throw new HttpError(500, 'Không giải nén được bản tải về.'); }
    const folder = fs.readdirSync(tmp, { withFileTypes: true }).find((e) => e.isDirectory() && e.name !== path.basename(tmp))?.name;
    if (!folder) throw new HttpError(500, 'Bản tải về không đúng định dạng.');
    const src = path.join(tmp, folder);
    for (const item of REPLACE) {
      const from = path.join(src, item);
      if (!fs.existsSync(from)) continue;
      const to = path.join(ROOT, item);
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(from, to, { recursive: true });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Bản mới lỗi cú pháp thì không khởi động lại, để app đang chạy vẫn dùng được.
async function verifySyntax() {
  for (const file of sources().filter((f) => f.endsWith('.js'))) {
    try {
      await run(process.execPath, ['--check', file], { windowsHide: true });
    } catch (e) {
      throw new HttpError(500, `Bản mới bị lỗi ở ${path.basename(file)} nên chưa cập nhật. ${String(e.stderr || e.message).split('\n').slice(0, 5).join(' ').slice(0, 200)}`);
    }
  }
}

// Gọi khi người dùng bấm Cập nhật: tải bản mới từ GitHub nếu có, rồi kiểm tra cú pháp trước khi khởi động lại.
export async function apply() {
  const remote = await fetchRemotePackage();
  if (remote && isNewer(remote.version, readPackage().version)) await pullFromGitHub();
  await verifySyntax();
}

// Mở máy chủ mới. Cửa sổ giao diện giữ nguyên và tự nối lại.
export function relaunch(appMode) {
  const options = { cwd: ROOT, detached: true, stdio: 'ignore' };
  const child = appMode && process.platform === 'win32'
    ? spawn('wscript.exe', [path.join(ROOT, 'launch.vbs'), 'restart'], options)
    : spawn(process.execPath, [path.join(ROOT, 'server', 'index.js'), ...(appMode ? ['--app'] : []), '--restarted'], { ...options, windowsHide: true });
  child.unref();
}
