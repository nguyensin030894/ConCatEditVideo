// Học phong cách từ video mẫu của người dùng: lấy khung hình, đo nhịp cắt cảnh, nhờ AI (Claude / Codex) xem rồi
// ghi lại thành một "Phong cách video" trong thư viện để các video sau làm theo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { run, ffmpeg, probe } from './ffmpeg.js';
import { HttpError, newId } from './store.js';
import { connection, visionAsker } from './ai.js';
import * as styles from './styles.js';

const SAMPLES = 12;
const PER_SHEET = 6;
const MAX_BYTES = 2e9;
const NL = '\n';

const CLI_LABEL = { codex: 'Codex CLI', claude: 'Claude CLI' };

// Kiểm tra từng công cụ cần dùng; cái nào thiếu thì kèm nút cài đặt (action) để giao diện hiện.
export async function tools() {
  const items = [];
  let ffOk = true;
  try { await run('ffmpeg', ['-version']); await run('ffprobe', ['-version']); } catch { ffOk = false; }
  items.push({
    id: 'ffmpeg', label: 'FFmpeg (lấy khung hình và đo nhịp cắt cảnh)', ok: ffOk,
    detail: ffOk ? 'Đã cài' : 'Chưa cài. Sau khi cài xong hãy tắt hẳn phần mềm rồi mở lại.',
    actions: ffOk ? [] : [{ label: 'Cài FFmpeg', url: '/api/stylelearn/install/ffmpeg' }],
  });
  const states = await Promise.all(['codex', 'claude'].map(async (name) => [name, await connection(name).catch(() => ({ connected: false }))]));
  const ready = states.some(([, c]) => c.connected);
  items.push({
    id: 'vision', label: 'AI xem được hình (Codex CLI hoặc Claude CLI)', ok: ready,
    detail: ready ? `Đang dùng ${states.filter(([, c]) => c.connected).map(([n]) => CLI_LABEL[n]).join(' / ')}` : 'Cần một trong hai. DeepSeek không xem được hình.',
    actions: ready ? [] : states.map(([name, c]) => (c.installed === false
      ? { label: `Cài ${CLI_LABEL[name]}`, url: `/api/cli/${name}/install` }
      : { label: `Đăng nhập ${CLI_LABEL[name]}`, url: `/api/cli/${name}/login` })),
  });
  return { ok: items.every((i) => i.ok), items };
}

// Mở cửa sổ PowerShell cài FFmpeg bằng winget.
export function installTool(name) {
  if (name !== 'ffmpeg') throw new HttpError(400, 'Công cụ không hỗ trợ');
  if (process.platform !== 'win32') throw new HttpError(400, 'Hãy cài FFmpeg từ ffmpeg.org rồi thêm vào PATH.');
  const script = [
    `Write-Host 'Đang cài FFmpeg bằng winget...'`,
    `winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements`,
    `if ($LASTEXITCODE -ne 0) { Write-Host 'Cài không thành công. Hãy tải FFmpeg từ ffmpeg.org.' -ForegroundColor Red; return }`,
    `Write-Host 'Cài xong. Hãy tắt hẳn phần mềm rồi mở lại.' -ForegroundColor Green`,
  ].join(NL);
  const encoded = Buffer.from(`& {${NL}${script}${NL}}`, 'utf16le').toString('base64');
  spawn('cmd.exe', ['/c', 'start', '', 'powershell.exe', '-NoExit', '-EncodedCommand', encoded], { detached: true, stdio: 'ignore' }).unref();
}

async function shotStats(file, seconds) {
  try {
    const out = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-t', String(seconds), '-i', file, '-an',
      '-vf', `scale=320:-2,select='gt(scene,0.32)',metadata=print:file=-`, '-f', 'null', '-']);
    const cuts = [...out.matchAll(/pts_time:([\d.]+)/g)].length;
    return { shots: cuts + 1, average: Math.round((seconds / (cuts + 1)) * 10) / 10 };
  } catch {
    return null;
  }
}

async function frame(file, at, out, size) {
  await ffmpeg(['-ss', String(at), '-i', file, '-frames:v', '1', '-vf', size, '-q:v', '3', out]);
  return out;
}

async function sheets(file, duration, dir) {
  const tile = 'scale=360:360:force_original_aspect_ratio=decrease,pad=360:360:(ow-iw)/2:(oh-ih)/2:black';
  const frames = [];
  for (let i = 0; i < SAMPLES; i++) frames.push(await frame(file, (duration * (i + 0.5)) / SAMPLES, path.join(dir, `s${i}.jpg`), tile));
  const out = [];
  for (let g = 0; g * PER_SHEET < frames.length; g++) {
    const part = frames.slice(g * PER_SHEET, (g + 1) * PER_SHEET);
    const layout = part.map((_, i) => `${(i % 3) * 360}_${Math.floor(i / 3) * 360}`).join('|');
    const sheet = path.join(dir, `sheet${g}.jpg`);
    await ffmpeg([...part.flatMap((f) => ['-i', f]), '-filter_complex', `${part.map((_, i) => `[${i}:v]`).join('')}xstack=inputs=${part.length}:layout=${layout}:fill=black[o]`, '-map', '[o]', '-frames:v', '1', sheet]);
    out.push(sheet);
  }
  return out;
}

const jsonOf = (reply) => {
  try { return JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)); } catch { return null; }
};

const SYSTEM = [
  'Bạn là chuyên gia chỉ đạo hình ảnh. Bạn nhận các ảnh ghép khung hình lấy đều từ một video mẫu (đọc từ trái sang phải, trên xuống dưới, theo thứ tự thời gian) và số liệu nhịp cắt cảnh.',
  'Nhiệm vụ: ghi lại PHONG CÁCH của video để một công cụ tạo ảnh AI vẽ được video mới có cùng cảm giác. Mô tả cách thể hiện (nét vẽ, ánh sáng, màu, bố cục, kiểu chữ), KHÔNG mô tả nội dung cụ thể hay tên riêng của video này.',
  'Trả về JSON đúng dạng, các mục viết bằng tiếng Anh (trừ name, pace, captions viết tiếng Việt), mỗi mục tối đa khoảng 400 ký tự:',
  '{"name":"tên phong cách ngắn","art":"chất liệu, nét vẽ, mức chân thực","lighting":"ánh sáng","palette":"bảng màu kèm mã hex chính","environment":"kiểu bối cảnh thường gặp","mood":"cảm xúc","camera":"bố cục, góc máy, độ sâu","avoid":"những thứ không nên có để giữ đúng phong cách","pace":"nhịp dựng: cảnh dài hay ngắn, kiểu chuyển cảnh, chuyển động","captions":"kiểu chữ và phụ đề: font, màu, vị trí, hiệu ứng, có khung hay không"}',
].join(NL);

// bytes: luồng upload của video mẫu. Trả về phong cách đã lưu.
export async function learn(req, filename, { provider }, notify) {
  const step = (message) => notify?.({ type: 'stylelearn', step: message });
  const ext = path.extname(String(filename)).toLowerCase();
  if (!['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'].includes(ext)) throw new HttpError(400, 'Video mẫu phải là MP4, MOV, MKV, WEBM hoặc AVI');
  const missing = (await tools()).items.filter((i) => !i.ok);
  if (missing.length) throw new HttpError(409, `Còn thiếu công cụ: ${missing.map((i) => i.label).join('; ')}. Bấm nút cài đặt rồi thử lại.`);
  const see = visionAsker(provider);
  if (!see) throw new HttpError(409, 'Chưa có AI xem được hình. Hãy cài và đăng nhập Codex CLI hoặc Claude CLI.');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stylelearn-'));
  try {
    step('Đang nhận video mẫu…');
    const file = path.join(dir, `sample${ext}`);
    let size = 0;
    req.on('data', (d) => { size += d.length; if (size > MAX_BYTES) req.destroy(new HttpError(400, 'Video mẫu tối đa 2 GB')); });
    await pipeline(req, fs.createWriteStream(file));
    const { duration, hasVideo } = await probe(file).catch(() => ({}));
    if (!hasVideo || !(duration > 1)) throw new HttpError(400, 'Không đọc được video mẫu này');

    step('Đang đo nhịp cắt cảnh…');
    const stats = await shotStats(file, Math.min(duration, 240));
    step('Đang lấy khung hình…');
    const pages = await sheets(file, duration, dir);
    step('AI đang xem video mẫu và ghi lại phong cách…');
    const user = [`Video mẫu dài ${Math.round(duration)} giây.`, stats && `Phát hiện khoảng ${stats.shots} cảnh, trung bình ${stats.average} giây mỗi cảnh.`,
      `Các ảnh ghép: ${pages.map((p) => path.basename(p)).join(', ')} (mỗi ảnh 3 cột).`].filter(Boolean).join(NL);
    let data = jsonOf(await see(SYSTEM, user, pages));
    if (!data) data = jsonOf(await see(SYSTEM, user, pages)); // thử lại một lần nếu AI trả sai định dạng
    if (!data) throw new HttpError(502, 'AI xem video nhưng trả về sai định dạng, hãy thử lại');

    step('Đang lưu phong cách…');
    const saved = styles.save({ ...data, name: String(data.name || '').trim() || `Phong cách học từ ${path.basename(filename, ext)}`.slice(0, 60), shot: stats?.shots >= 3 ? stats.average : 0 });
    const refs = [];
    for (const at of [0.2, 0.5, 0.8]) {
      const name = `${newId()}.jpg`;
      fs.mkdirSync(styles.refsDir(saved.id), { recursive: true });
      await frame(file, duration * at, path.join(styles.refsDir(saved.id), name), 'scale=720:720:force_original_aspect_ratio=decrease');
      refs.push(name);
    }
    return styles.save({ ...saved, refs });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
