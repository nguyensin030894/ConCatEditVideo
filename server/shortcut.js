// Tự tạo shortcut ngoài Desktop khi chạy lần đầu, để người dùng chỉ cần bấm đúp mà không phải
// tự tạo thủ công. Chỉ thử một lần (đánh dấu bằng file trong data/), không chặn phần mềm chạy nếu lỗi.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, DATA } from './store.js';

const run = promisify(execFile);
const MARKER = path.join(DATA, '.shortcut-created');
const esc = (s) => s.replace(/'/g, "''");

export async function ensureDesktopShortcut() {
  // Bỏ qua trên máy không phải Windows, hoặc khi đang chạy thử nghiệm (TOOL_DATA_DIR được đặt
  // riêng), hoặc đã từng thử tạo rồi, để không tạo nhầm shortcut thật trên máy phát triển mỗi lần test.
  if (process.platform !== 'win32' || process.env.TOOL_DATA_DIR || fs.existsSync(MARKER)) return;
  try {
    const target = path.join(ROOT, 'launch.vbs');
    const icon = path.join(ROOT, 'public', 'icon.ico');
    const link = path.join(os.homedir(), 'Desktop', 'Con Cat Edit Video.lnk');
    const script = [
      "$s = New-Object -ComObject WScript.Shell",
      `$lnk = $s.CreateShortcut('${esc(link)}')`,
      "$lnk.TargetPath = 'wscript.exe'",
      `$lnk.Arguments = '"${esc(target)}"'`,
      `$lnk.IconLocation = '${esc(icon)},0'`,
      `$lnk.WorkingDirectory = '${esc(ROOT)}'`,
      "$lnk.Save()",
    ].join('\n');
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
  } catch { /* tạo không được thì người dùng tự tạo theo README, không chặn phần mềm chạy */ }
  finally { try { fs.writeFileSync(MARKER, String(Date.now())); } catch { /* không quan trọng */ } }
}
