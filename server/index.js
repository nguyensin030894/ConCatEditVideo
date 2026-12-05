import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as store from './store.js';
import * as ai from './ai.js';
import * as voice from './voice.js';
import * as update from './update.js';
import * as asr from './asr.js';
import * as previews from './previews.js';
import * as narration from './narrate.js';
import * as music from './music.js';
import * as studio from './studio.js';
import * as products from './products.js';
import * as license from './license.js';
import * as voicesetup from './voicesetup.js';
import * as devpublish from './devpublish.js';
import { openFolder } from './openfolder.js';
import { ensureDesktopShortcut } from './shortcut.js';
import { importUpload, ensureWave, isProcessing, resumePending } from './media.js';
import { exportVideo } from './export.js';
import { FONTS, listFonts, saveFont, saveTextFrame } from './assets.js';
import { systemFonts, systemFontFile } from './fontindex.js';

const { ROOT, DATA, EXPORTS, HttpError } = store;
const PORT = Number(process.env.PORT) || 5178;
const APP_MODE = process.argv.includes('--app');

// Lỗi không bắt được ở đâu đó vẫn phải ghi lại được: ghi thẳng vào file bằng hàm đồng bộ (không qua
// console, dễ bị mất dòng cuối khi output đang đổ ra file và tiến trình thoát ngay sau đó) rồi mới thoát.
function fatal(label, e) {
  try { fs.appendFileSync(path.join(DATA, 'app.log'), `\n[${label}] ${e?.stack || e?.message || e}\n`); } catch { /* không ghi được thì cũng không làm gì hơn được */ }
  process.exitCode = 1;
  process.exit(1);
}
process.on('uncaughtException', (e) => fatal('Lỗi không bắt được', e));
process.on('unhandledRejection', (e) => fatal('Promise bị từ chối không ai bắt', e));
const RESTARTED = process.argv.includes('--restarted'); // khởi động lại sau cập nhật: cửa sổ đã mở sẵn
const PUBLIC = path.join(ROOT, 'public');
const URL_APP = `http://127.0.0.1:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp',
};

/* ---------- Sự kiện đẩy về giao diện ---------- */
const clients = new Set();
let exportJob = null;
let idleTimer = null;
let working = 0; // số yêu cầu tạo / ghi đang chạy, để không cập nhật giữa chừng
let updating = false;
let opened = false; // đã có cửa sổ nối vào
const notify = (event) => clients.forEach((res) => res.write(`data: ${JSON.stringify(event)}\n\n`));

// Đóng cửa sổ app thì tự tắt máy chủ để không chiếm RAM.
// Chờ vài giây để tải lại trang không bị tắt nhầm; đang xuất hoặc xử lý video thì làm xong mới tắt.
function scheduleExit(delay = 6000) {
  clearTimeout(idleTimer);
  if (!APP_MODE || updating || clients.size) return;
  idleTimer = setTimeout(() => (exportJob || isProcessing() ? scheduleExit(2000) : shutdown()), delay);
}

async function shutdown() {
  if (opened && store.getSettings().closeStudio !== 'off') await studio.close();
  if (!clients.size) process.exit(0); // vừa mở lại cửa sổ trong lúc đang tắt thì chạy tiếp
}

async function body(req, limit = 5e6) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Dữ liệu quá lớn');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
const jsonBody = async (req, limit) => {
  try { return JSON.parse((await body(req, limit)).toString('utf8') || '{}'); }
  catch (e) { throw e instanceof HttpError ? e : new HttpError(400, 'Dữ liệu không hợp lệ'); }
};

function send(res, status, data, headers = {}) {
  const isBuffer = Buffer.isBuffer(data);
  res.writeHead(status, { 'Content-Type': isBuffer ? 'application/octet-stream' : 'application/json; charset=utf-8', ...headers });
  res.end(isBuffer ? data : JSON.stringify(data ?? { ok: true }));
}

function serveFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); if (!stat.isFile()) throw new Error(); }
  catch { return send(res, 404, { error: 'Không tìm thấy' }); }
  const headers = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0;
  let end = stat.size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    else start = Math.max(0, stat.size - Number(range[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(headers['Content-Range'] ? 206 : 200, headers);
  if (!stat.size || req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, { start, end });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const inside = (base, rel) => {
  const full = path.resolve(base, '.' + path.sep + rel);
  if (!full.startsWith(base + path.sep)) throw new HttpError(403, 'Không được phép');
  return full;
};

const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), handler });

route('GET', '/api/projects', () => store.listProjects());
route('POST', '/api/projects', async (req) => { const b = await jsonBody(req); return store.createProject(b.name, b.ratio); });
route('GET', '/api/projects/:id', (req, res, [id]) => store.getProject(id));
route('PUT', '/api/projects/:id', async (req, res, [id]) => store.saveProject(id, await jsonBody(req, 2e7)));
route('DELETE', '/api/projects/:id', (req, res, [id]) => fs.rmSync(store.projectDir(id), { recursive: true, force: true }));
route('POST', '/api/projects/:id/media', (req, res, [id], q) => importUpload(id, req, q.get('name') || 'file', notify));
route('POST', '/api/projects/:id/media/:mid/wave', (req, res, [id, mid]) => ensureWave(id, mid));
route('DELETE', '/api/projects/:id/media/:mid', (req, res, [id, mid]) => store.removeMedia(id, mid));
route('POST', '/api/projects/:id/speak', async (req, res, [id]) => { const b = await jsonBody(req); return narration.speakToMedia(id, b.text, b.voiceId, b.speed, notify); });
route('POST', '/api/narrate', async (req) => { const b = await jsonBody(req); return narration.createDraft(b.text, b.voiceId, b.speed, (done, total) => notify({ type: 'narrate', done, total }), b.fit); });
route('GET', '/api/narrate/:id/audio', (req, res, [id]) => serveFile(req, res, narration.draftFile(id)));
route('POST', '/api/projects/:id/narrate/:draft', (req, res, [id, draft]) => narration.useDraft(id, draft, notify));

route('POST', '/api/projects/:id/export', async (req, res, [id]) => {
  if (exportJob) throw new HttpError(409, 'Đang xuất một video khác');
  const options = await jsonBody(req, 2e7);
  store.projectDir(id);
  const controller = new AbortController();
  exportJob = controller;
  const tell = (event) => notify({ type: 'export', tag: options.tag === 'ai' ? 'ai' : undefined, ...event });
  exportVideo(id, options, (percent, label) => tell({ state: 'running', percent, label }), controller.signal)
    .then((r) => tell({ state: 'done', ...r }))
    .catch((e) => tell({ state: 'error', error: controller.signal.aborted ? 'Đã hủy xuất video' : e.message }))
    .finally(() => { exportJob = null; });
});
route('DELETE', '/api/export', () => { exportJob?.abort(); });
route('POST', '/api/open-exports', () => {
  openFolder(EXPORTS);
});

route('POST', '/api/textframes/:session/:n', async (req, res, [session, n]) => saveTextFrame(session, n, await body(req, 2e7)));
route('GET', '/api/fonts', () => listFonts());
route('GET', '/api/fonts/system', () => systemFonts());
route('POST', '/api/fonts', async (req, res, p, q) => saveFont(q.get('name') || '', await body(req, 3e7)));

route('GET', '/api/settings', () => store.publicSettings());
route('PUT', '/api/settings', async (req) => { store.saveSettings(await jsonBody(req)); return store.publicSettings(); });
route('GET', '/api/deepseek/models', async () => ({ models: await ai.deepseekModels() }));
route('GET', '/api/ai/status', (req, res, p, q) => ai.connection(q.get('provider')));
route('POST', '/api/cli/:name/check', (req, res, [name]) => ai.cliStatus(name));
route('POST', '/api/cli/:name/:action', (req, res, [name, action]) => ai.openCliTerminal(name, action));
route('GET', '/api/skills', () => ai.listSkills());
route('POST', '/api/skills', async (req) => ai.saveSkill(await jsonBody(req)));
route('DELETE', '/api/skills/:id', (req, res, [id]) => ai.deleteSkill(id));
route('POST', '/api/aiedit', async (req) => ai.planEdit(await jsonBody(req)));
route('POST', '/api/post', async (req) => ai.writePost(await jsonBody(req)));
route('POST', '/api/script', async (req) => ai.writeScript(await jsonBody(req), (step) => notify({ type: 'script', step })));

route('GET', '/api/voices', () => voice.listVoices());
route('GET', '/api/voices/engines', () => voice.engines());
route('GET', '/api/voicesetup', () => voicesetup.status());
route('POST', '/api/voicesetup', () => voicesetup.install((step) => notify({ type: 'voicesetup', step })));
route('POST', '/api/voices/preview', async (req, res) => {
  const b = await jsonBody(req);
  send(res, 200, await previews.get(b.text, b.voiceId), { 'Content-Type': 'audio/mpeg' });
});
route('POST', '/api/voices', async (req, res, p, q) => {
  const id = await voice.cloneVoice(q.get('name') || 'Giọng của tôi', q.get('file') || 'voice.wav', await body(req, 5e7));
  previews.prefetch(previews.SAMPLE, id); // giọng mới được đọc sẵn câu mẫu ngay
  return { id };
});

route('POST', '/api/projects/:id/captions', async (req, res, [id]) => { const b = await jsonBody(req); return asr.words(id, b.mediaId, b.start, b.duration); });
route('GET', '/api/voices/prefetch', () => previews.status());
route('POST', '/api/voices/prefetch', async (req) => { const b = await jsonBody(req); return previews.prefetch(b.text, b.voiceId); });
route('DELETE', '/api/voices/:id', (req, res, [id]) => voice.removeVoice(id));

route('GET', '/api/products', () => products.view());
route('POST', '/api/products/refresh', () => products.refresh());
route('GET', '/api/products/cover/:video', async (req, res, [video]) => serveFile(req, res, await products.cover(video)));
route('POST', '/api/products/search', async (req) => products.search((await jsonBody(req)).keyword));
route('POST', '/api/products/unfollow', async (req) => products.unfollow((await jsonBody(req)).keyword));
route('POST', '/api/products/:id/videos', (req, res, [id]) => products.videos(id));
route('PUT', '/api/products/:id', async (req, res, [id]) => products.note(id, (await jsonBody(req)).commission));
route('DELETE', '/api/products/:id', (req, res, [id]) => products.remove(id));

route('GET', '/api/music', () => music.list());
route('POST', '/api/music', async (req) => music.addLink((await jsonBody(req)).url));
route('GET', '/api/music/:id/audio', (req, res, [id]) => serveFile(req, res, music.fileOf(id)));
route('PUT', '/api/music/:id', async (req, res, [id]) => music.rename(id, (await jsonBody(req)).name));
route('DELETE', '/api/music/:id', (req, res, [id]) => music.remove(id));
route('POST', '/api/projects/:id/music/:track', (req, res, [id, track]) => music.addToProject(id, track, notify));

route('GET', '/api/license', () => license.status());
route('POST', '/api/license', async (req) => license.activate((await jsonBody(req)).key));

route('GET', '/api/devpublish', () => devpublish.status());
route('POST', '/api/devpublish', async (req) => {
  const result = await devpublish.publish((await jsonBody(req)).note);
  update.forgetRemote();
  return result;
});

route('GET', '/api/version', () => update.status());
route('POST', '/api/update', async () => {
  const busy = () => exportJob || isProcessing() || working > 1; // 1 là chính yêu cầu này
  if (updating || busy()) throw new HttpError(409, 'Tool đang làm việc (xuất, xử lý video hoặc tạo giọng). Đợi xong rồi cập nhật.');
  updating = true;
  try { await update.apply(); }
  catch (e) { updating = false; throw e; }
  clearTimeout(idleTimer);
  // Trả lời xong mới đóng cổng, mở máy chủ mới rồi thoát.
  setTimeout(() => {
    server.close();
    server.closeAllConnections();
    update.relaunch(APP_MODE);
    setTimeout(() => process.exit(0), 300);
  }, 300);
});

const server = http.createServer(async (req, res) => {
  try {
    // Chỉ nhận yêu cầu từ chính giao diện này, chặn trang web khác gọi vào máy.
    const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
    const origin = req.headers.origin;
    if (!hosts.includes(req.headers.host) || (origin && !hosts.includes(origin.replace(/^http:\/\//, '')))
      || req.headers['sec-fetch-site'] === 'cross-site') {
      return send(res, 403, { error: 'Không được phép' });
    }
    const url = new URL(req.url, URL_APP);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(': ok\n\n');
      clients.add(res);
      opened = true;
      clearTimeout(idleTimer);
      res.on('close', () => { clients.delete(res); scheduleExit(); });
      return;
    }
    if (pathname.startsWith('/api/')) {
      // Chưa kích hoạt thì chỉ cho xem trạng thái, kích hoạt và cập nhật; mọi thao tác khác bị chặn ở đây,
      // không chỉ ẩn trên giao diện, nên sửa file giao diện không mở khóa được.
      if (!license.openWithoutLicense(pathname) && !license.status().licensed) {
        return send(res, 403, { error: 'Phần mềm chưa được kích hoạt. Dán khóa kích hoạt ở khung hiện ra rồi thử lại.', licenseRequired: true });
      }
      for (const r of routes) {
        const m = req.method === r.method && pathname.match(r.re);
        if (!m) continue;
        const writes = req.method !== 'GET';
        if (writes) working++;
        try {
          const result = await r.handler(req, res, m.slice(1), url.searchParams);
          if (!res.headersSent) send(res, 200, result);
        } finally {
          if (writes) working--;
        }
        return;
      }
      return send(res, 404, { error: 'Không tìm thấy' });
    }
    const media = pathname.match(/^\/media\/([a-f0-9]{12})\/([\w.-]+)$/);
    if (media) return serveFile(req, res, inside(path.join(store.projectDir(media[1]), 'media'), media[2]));
    if (pathname.startsWith('/sysfonts/')) {
      const file = systemFontFile(pathname.slice(10));
      if (!file) return send(res, 404, { error: 'Không tìm thấy font' });
      return serveFile(req, res, file);
    }
    if (pathname.startsWith('/fonts/')) return serveFile(req, res, inside(FONTS, pathname.slice(7)));
    if (pathname.startsWith('/exports/')) return serveFile(req, res, inside(EXPORTS, pathname.slice(9)));
    return serveFile(req, res, inside(PUBLIC, pathname === '/' ? 'index.html' : pathname.slice(1)));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
    else res.end();
  }
});
server.requestTimeout = 0; // cho phép tải lên video lớn

function openWindow() {
  if (process.platform !== 'win32') return console.log(`Mở trình duyệt: ${URL_APP}`);
  spawn('cmd.exe', ['/c', 'start', '', 'msedge', `--app=${URL_APP}`], { detached: true, stdio: 'ignore' }).unref();
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && APP_MODE) { openWindow(); setTimeout(() => process.exit(0), 1500); }
  else fatal('Lỗi máy chủ', e);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Con Cat Edit Video đang chạy tại ${URL_APP}`);
  resumePending(notify);
  music.removeGenerated();
  // Mở phần mềm là đọc sẵn câu mẫu cho giọng nào còn thiếu; đã đủ thì không nạp bộ giọng.
  previews.prefetch(previews.SAMPLE, store.getSettings().voiceId);
  ensureDesktopShortcut();
  if (APP_MODE) {
    if (!RESTARTED) openWindow();
    scheduleExit(90000); // cửa sổ không mở được thì cũng không chạy ngầm mãi
  }
});
