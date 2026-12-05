// Tự cài giọng đọc tiếng Việt (VieNeu) ngay trên máy người dùng, không cần cài VoiceStudio.
// Chỉ tải một bản Python gọn (python.org, không ảnh hưởng máy) và gói "vieneu" (chạy CPU, không cần GPU)
// vào thư mục dữ liệu riêng của tool. Mô hình giọng (vài chục MB) được "vieneu" tự tải từ Hugging Face
// lúc đọc câu đầu tiên, không phải lúc cài.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA, HttpError } from './store.js';

const run = promisify(execFile);
const DIR = path.join(DATA, 'pyvoice');
export const PYTHON = path.join(DIR, 'python.exe');
export const PRESETS = path.join(DIR, 'Lib', 'site-packages', 'vieneu', 'assets', 'voices_v3_turbo.json');

const PY_VERSION = '3.13.16';
const PY_URL = `https://www.python.org/ftp/python/${PY_VERSION}/python-${PY_VERSION}-embed-amd64.zip`;
const GETPIP_URL = 'https://bootstrap.pypa.io/get-pip.py';

export const isInstalled = () => fs.existsSync(PYTHON) && fs.existsSync(path.join(DIR, 'Lib', 'site-packages', 'vieneu'));

let busy = null; // cài đang chạy, để bấm nhiều lần không chạy trùng
export function status() {
  return { installed: isInstalled(), installing: !!busy };
}

async function download(url, dest) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(180000) });
  } catch {
    throw new Error(`Không tải được ${url}, kiểm tra lại mạng`);
  }
  if (!res.ok) throw new Error(`Tải ${url} bị lỗi ${res.status}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

async function runInstall(onStep) {
  fs.mkdirSync(DIR, { recursive: true });
  try {
    onStep?.('Đang tải Python gọn (~10 MB)...');
    const zipPath = path.join(DIR, 'python-embed.zip');
    await download(PY_URL, zipPath);

    onStep?.('Đang giải nén...');
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${DIR}' -Force`]);
    fs.rmSync(zipPath, { force: true });

    // Bản Python rút gọn mặc định tắt "site" (tắt pip/site-packages); cần mở lại để cài được gói.
    const pthName = fs.readdirSync(DIR).find((f) => /^python\d+\._pth$/.test(f));
    if (pthName) {
      const file = path.join(DIR, pthName);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^#\s*import site/m, 'import site'));
    }

    onStep?.('Đang cài pip...');
    const getPip = path.join(DIR, 'get-pip.py');
    await download(GETPIP_URL, getPip);
    await run(PYTHON, [getPip, '--no-warn-script-location'], { windowsHide: true, timeout: 120000 });
    fs.rmSync(getPip, { force: true });

    onStep?.('Đang cài gói giọng đọc (có thể mất vài phút)...');
    await run(PYTHON, ['-m', 'pip', 'install', 'vieneu', '--no-warn-script-location'], { windowsHide: true, timeout: 20 * 60 * 1000 });

    if (!isInstalled()) throw new Error('Cài xong nhưng không thấy gói giọng đọc, thử lại.');
    onStep?.('Xong, đã có giọng đọc tiếng Việt.');
  } catch (e) {
    fs.rmSync(DIR, { recursive: true, force: true });
    throw new HttpError(500, `Cài giọng đọc thất bại: ${String(e.stderr || e.message || e).slice(0, 300)}`);
  }
}

export function install(onStep) {
  if (isInstalled()) return Promise.resolve(status());
  if (busy) return busy;
  if (process.platform !== 'win32') throw new HttpError(400, 'Cài giọng đọc tự động hiện chỉ hỗ trợ Windows.');
  busy = runInstall(onStep).then(() => status()).finally(() => { busy = null; });
  return busy;
}
