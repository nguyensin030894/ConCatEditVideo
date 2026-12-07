// Proxy riêng cho Muse: một số tính năng của Muse chỉ mở cho IP Hoa Kỳ / Canada. Khi có proxy trong Cài đặt, Muse chạy
// trong trình duyệt và hồ sơ riêng đi qua proxy đó, nên ChatGPT, Flow và phần còn lại của máy vẫn dùng IP thật.
import net from 'node:net';
import { HttpError, getSettings } from './store.js';

const RELAY_PORT = Number(process.env.TOOL_MUSE_RELAY_PORT) || 9336;

// Nhận: host:port, host:port:user:pass, http://user:pass@host:port, socks5://host:port. Để trống trả về null.
export function parse(text) {
  let s = String(text || '').trim();
  if (!s) return null;
  const bad = () => new HttpError(400, 'Proxy không đúng dạng. Ví dụ: 1.2.3.4:8000, 1.2.3.4:8000:tên:mậtkhẩu hoặc socks5://1.2.3.4:1080');
  if (!s.includes('://')) {
    const p = s.split(':');
    if (!s.includes('@') && p.length >= 4) s = `${encodeURIComponent(p[2])}:${encodeURIComponent(p.slice(3).join(':'))}@${p[0]}:${p[1]}`;
    s = `http://${s}`;
  }
  const m = s.match(/^(https?|socks5):\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([a-z0-9.-]+):(\d{2,5})\/?$/i);
  if (!m || Number(m[5]) > 65535) throw bad();
  const [, scheme, user = '', pass = '', host, port] = m;
  const type = scheme.toLowerCase() === 'socks5' ? 'socks5' : 'http';
  if (type === 'socks5' && user) throw new HttpError(400, 'Proxy socks5 có mật khẩu chưa dùng được. Hãy dùng proxy HTTP của cùng nhà cung cấp.');
  const dec = (x) => { try { return decodeURIComponent(x); } catch { return x; } };
  return { type, host, port: Number(port), user: dec(user), pass: dec(pass) };
}

export const current = () => parse(getSettings().museProxy);
export const label = (text) => { try { const p = parse(text); return p ? `${p.type}://${p.host}:${p.port}` : ''; } catch { return ''; } };

// Trình duyệt không nhận tên/mật khẩu proxy trên dòng lệnh: chạy một trạm chuyển tiếp trong máy, tự gắn mật khẩu rồi gửi sang proxy thật.
let relay = null;
function startRelay() {
  relay ||= new Promise((resolve, reject) => {
    const server = net.createServer((client) => {
      const up = current();
      if (!up?.user) return client.destroy();
      const remote = net.connect(up.port, up.host);
      const stop = () => { client.destroy(); remote.destroy(); };
      client.on('error', stop);
      remote.on('error', stop);
      let head = Buffer.alloc(0);
      const first = (chunk) => {
        head = Buffer.concat([head, chunk]);
        const end = head.indexOf('\r\n\r\n');
        if (end < 0) { if (head.length > 65536) stop(); return; }
        client.off('data', first);
        client.pause();
        const lines = head.subarray(0, end).toString('latin1').split('\r\n').filter((l) => !/^(proxy-authorization|connection|proxy-connection):/i.test(l));
        // Yêu cầu http thường (không phải CONNECT) thì đóng sau mỗi lượt, để lượt nào cũng được gắn mật khẩu.
        if (!lines[0].startsWith('CONNECT ')) lines.push('Connection: close');
        lines.push(`Proxy-Authorization: Basic ${Buffer.from(`${up.user}:${up.pass}`).toString('base64')}`);
        remote.write(`${lines.join('\r\n')}\r\n\r\n`, 'latin1');
        remote.write(head.subarray(end + 4));
        client.pipe(remote);
        remote.pipe(client);
      };
      client.on('data', first);
    });
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE') return resolve(); // một bản khác của phần mềm đang chạy trạm này
      relay = null;
      reject(new HttpError(500, `Không mở được trạm proxy: ${e.message}`));
    });
    server.listen(RELAY_PORT, '127.0.0.1', () => { server.unref(); resolve(); });
  });
  return relay;
}

// Tham số dòng lệnh cho trình duyệt Muse.
export async function browserArgs(p) {
  if (p.user) await startRelay();
  const address = p.user ? `http://127.0.0.1:${RELAY_PORT}` : `${p.type}://${p.host}:${p.port}`;
  return [`--proxy-server=${address}`, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp']; // không để WebRTC lộ IP thật
}
