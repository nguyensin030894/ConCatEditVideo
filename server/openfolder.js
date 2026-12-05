// Mở thư mục và đưa cửa sổ đó lên trước. Máy chủ chạy nền nên Windows không cho cửa sổ do nó mở
// tự giành tiêu điểm (cửa sổ nằm chìm phía dưới), phải gọi SetForegroundWindow qua PowerShell.
import { spawn } from 'node:child_process';

const SCRIPT = `
$target = $env:TEV_FOLDER
$shell = New-Object -ComObject Shell.Application
function Find-Folder { $shell.Windows() | Where-Object { try { $_.Document.Folder.Self.Path -eq $target } catch { $false } } | Select-Object -First 1 }
$win = Find-Folder
if (-not $win) {
  Start-Process explorer.exe -ArgumentList ('"' + $target + '"')
  for ($i = 0; $i -lt 50 -and -not $win; $i++) { Start-Sleep -Milliseconds 100; $win = Find-Folder }
}
if ($win) {
  Add-Type -Namespace Tev -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
'@
  $h = [IntPtr]$win.HWND
  if ([Tev.Win]::IsIconic($h)) { [void][Tev.Win]::ShowWindowAsync($h, 9) }
  # Nhấn nhả phím Alt để Windows cho phép đổi cửa sổ đang hoạt động.
  [Tev.Win]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [Tev.Win]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][Tev.Win]::SetForegroundWindow($h)
}
`;

export function openFolder(folder) {
  if (process.platform !== 'win32') {
    spawn('xdg-open', [folder], { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { windowsHide: true, stdio: 'ignore', env: { ...process.env, TEV_FOLDER: folder } });
  // Không chạy được PowerShell thì vẫn mở thư mục theo cách cũ.
  const fallback = () => spawn('explorer.exe', [folder], { detached: true, stdio: 'ignore' }).unref();
  child.on('error', fallback);
  child.on('exit', (code) => { if (code) fallback(); });
  child.unref();
}
