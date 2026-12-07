// Tình trạng đăng nhập các tài khoản tạo ảnh và video (ChatGPT, Muse, Google Flow) cho thanh trên cùng và phần Cài đặt.
// Kiểm tra mở trang của từng dịch vụ nên chỉ làm khi cửa sổ render đang chạy (hoặc khi người dùng bấm Kiểm tra), kết quả giữ 5 phút.
import * as cdp from './cdp.js';
import * as chatgpt from './chatgpt.js';
import * as muse from './muse.js';
import * as flow from './flow.js';
import { getSettings } from './store.js';

const PORT = Number(process.env.TOOL_CDP_PORT) || 9333;
const TTL = 5 * 60000;
const unknown = { state: 'unknown', detail: 'Chưa kiểm tra' };
let cache = null;
let pending = null;

const pack = (s) => ({ state: s.loggedIn ? 'ok' : 'out', detail: s.detail });
const safe = async (fn) => { try { return pack(await fn()); } catch (e) { return { state: 'unknown', detail: e.message }; } };

async function refresh() {
  // Lần lượt từng dịch vụ để không mở nhiều tab cùng lúc.
  const gpt = await safe(() => chatgpt.status());
  const m = await safe(() => muse.status());
  const f = await safe(() => flow.status());
  cache = { at: Date.now(), chatgpt: gpt, muse: m, flow: f };
  return cache;
}

export async function get(fresh) {
  const blockedUntil = chatgpt.blockedUntil();
  const alive = await cdp.alive(PORT);
  if (fresh || (alive && (!cache || Date.now() - cache.at > TTL))) {
    pending ||= refresh().finally(() => { pending = null; });
    await pending;
  }
  const base = cache || { at: 0, chatgpt: unknown, muse: unknown, flow: unknown };
  // DeepSeek dùng API key nên chỉ cần xem đã nhập key chưa (không tốn lượt gọi).
  const deepseek = getSettings().deepseekKey ? { state: 'ok', detail: 'Đã có API key' } : { state: 'out', detail: 'Chưa có API key, nhập ở Cài đặt' };
  return { ...base, deepseek, running: alive, blockedUntil };
}
