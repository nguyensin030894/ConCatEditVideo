// Tắt app VoiceStudio khi đóng phần mềm để trả lại RAM (máy chủ giọng đọc của nó giữ vài GB).
import { execFile } from 'node:child_process';

// Nhờ app tự đóng trước; sau vài giây còn sót thì buộc tắt, kể cả máy chủ Python chạy kèm.
const script = (name, marker) => `
$ErrorActionPreference = 'SilentlyContinue'
$apps = @(Get-Process -Name '${name}')
if ($apps) {
  $apps | ForEach-Object { [void]$_.CloseMainWindow() }
  $apps | Wait-Process -Timeout 4
  if (Get-Process -Name '${name}') { taskkill.exe /f /t /im '${name}.exe' | Out-Null }
}
Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -like '*${marker}*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
exit 0
`;

export function close(name = 'VoiceStudio', marker = '\\VoiceStudio\\runtime\\') {
  if (process.platform !== 'win32') return Promise.resolve();
  const encoded = Buffer.from(script(name, marker), 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 20000 }, (error) => {
      if (error) console.error(`Chưa tắt được ${name}: ${error.message.split('\n')[0]}`);
      resolve();
    });
  });
}
