// Điều khiển một cửa sổ trình duyệt (Edge / Chrome) qua Chrome DevTools Protocol.
// Dùng WebSocket có sẵn của Node nên không cần cài thư viện nào, và không tốn RAM khi không dùng tới.
import { HttpError } from './store.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

export const endpoint = (port, path = '') => `http://127.0.0.1:${port}${path}`;

// Cổng gỡ lỗi có mở không (trình duyệt đã chạy chưa).
export async function alive(port) {
  try {
    const res = await fetch(endpoint(port, '/json/version'), { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch { return false; }
}

export async function targets(port) {
  const res = await fetch(endpoint(port, '/json/list'), { signal: AbortSignal.timeout(5000) });
  return (await res.json()).filter((t) => t.type === 'page');
}

export async function newTab(port, url) {
  // Từ Chrome 111 trở đi, mở tab mới phải dùng PUT.
  const res = await fetch(endpoint(port, `/json/new?${encodeURIComponent(url)}`), { method: 'PUT', signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new HttpError(502, 'Không mở được tab mới trong trình duyệt');
  return res.json();
}

// Mở một cửa sổ trình duyệt mới (không phải tab) để chạy song song nhiều việc.
export async function newWindow(port, url) {
  const info = await (await fetch(endpoint(port, '/json/version'), { signal: AbortSignal.timeout(5000) })).json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  const id = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ws.close(); reject(new HttpError(502, 'Không mở được cửa sổ ChatGPT mới')); }, 10000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url, newWindow: true } })));
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      if (m.error) reject(new HttpError(502, m.error.message)); else resolve(m.result.targetId);
    });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new HttpError(502, 'Không nối được vào trình duyệt')); });
  });
  for (let i = 0; i < 20; i++) {
    const found = (await targets(port)).find((t) => t.id === id);
    if (found) return found;
    await sleep(250);
  }
  throw new HttpError(502, 'Cửa sổ ChatGPT mới không xuất hiện');
}

export async function closeTarget(port, id) {
  await fetch(endpoint(port, `/json/close/${id}`), { signal: AbortSignal.timeout(5000) }).catch(() => {});
}

export class Page {
  constructor(socket, target) {
    this.socket = socket;
    this.target = target;
    this.next = 1;
    this.waiting = new Map();
    this.closed = false;
    socket.addEventListener('message', (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      const job = m.id && this.waiting.get(m.id);
      if (!job) return;
      this.waiting.delete(m.id);
      clearTimeout(job.timer);
      if (m.error) job.reject(new Error(m.error.message || 'Lỗi trình duyệt'));
      else job.resolve(m.result);
    });
    const end = () => {
      this.closed = true;
      for (const job of this.waiting.values()) { clearTimeout(job.timer); job.reject(new Error('Cửa sổ trình duyệt đã đóng')); }
      this.waiting.clear();
    };
    socket.addEventListener('close', end);
    socket.addEventListener('error', end);
  }

  static open(target) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      const timer = setTimeout(() => { socket.close(); reject(new Error('Trình duyệt không trả lời')); }, 10000);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(new Page(socket, target)); });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Không nối được vào trình duyệt')); });
    });
  }

  send(method, params = {}, timeout = 30000) {
    if (this.closed) return Promise.reject(new Error('Cửa sổ trình duyệt đã đóng'));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(`Trình duyệt không phản hồi (${method})`)); }, timeout);
      this.waiting.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  // Chạy một đoạn JavaScript trong trang và lấy giá trị trả về (đoạn mã có thể trả về Promise).
  async eval(expression, timeout = 30000) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeout);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Lỗi chạy mã trong trang');
    return r.result.value;
  }

  // Nạp trang rồi đợi nó tải xong.
  async goto(url, timeout = 45000) {
    await this.send('Page.navigate', { url });
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      await sleep(400);
      if (await this.eval('document.readyState').catch(() => '') === 'complete') return;
    }
    throw new Error('Trang tải quá lâu');
  }

  async type(text) { await this.send('Input.insertText', { text }); }

  async key(key, code, vk) {
    const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text: key === 'Enter' ? '\r' : undefined, ...base });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  // Đặt file cho ô chọn file (ảnh tham chiếu đính kèm vào khung chat).
  async attach(selector, files) {
    const { root } = await this.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await this.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    if (!nodeIds.length) return false;
    await this.send('DOM.setFileInputFiles', { nodeId: nodeIds[0], files });
    return true;
  }

  // Hiện cửa sổ cho người dùng thao tác, hoặc đẩy ra ngoài màn hình để chạy ngầm.
  async window(visible, slot = 0) {
    const { windowId } = await this.send('Browser.getWindowForTarget');
    const bounds = visible
      ? { windowState: 'normal', left: 80 + slot * 40, top: 40 + slot * 30, width: 1100, height: 820 }
      : { windowState: 'normal', left: -3000, top: 40 + slot * 30, width: 1100, height: 820 };
    await this.send('Browser.setWindowBounds', { windowId, bounds });
    if (visible) await this.send('Page.bringToFront');
  }

  close() {
    try { this.socket.close(); } catch { /* đã đóng */ }
  }
}
