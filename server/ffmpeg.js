import { spawn } from 'node:child_process';

export function run(cmd, args, { onLine, signal, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, signal, cwd });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d;
      if (onLine) String(d).split(/\r?\n/).forEach(onLine);
    });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`Không tìm thấy ${cmd}. Hãy cài FFmpeg.`) : e));
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} lỗi (${code}): ${err.trim().slice(-800)}`))));
  });
}

export const ffmpeg = (args, opts) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], opts);

let encoder;
// Dùng card NVIDIA nếu mã hóa thử thành công, ngược lại dùng CPU.
export function videoEncoder() {
  encoder ??= ffmpeg(['-f', 'lavfi', '-i', 'color=s=640x360:d=0.2', '-c:v', 'h264_nvenc', '-f', 'null', '-'])
    .then(() => ({ name: 'NVIDIA (h264_nvenc)', args: ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '21', '-b:v', '0'] }))
    .catch(() => ({ name: 'CPU (libx264)', args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'] }));
  return encoder;
}

export async function probe(file) {
  const raw = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const info = JSON.parse(raw);
  const video = info.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = info.streams.find((s) => s.codec_type === 'audio');
  let width = video?.width || 0;
  let height = video?.height || 0;
  const rotation = Number(video?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation || 0);
  if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  return {
    duration: Number(info.format.duration) || 0,
    width,
    height,
    hasVideo: !!video,
    hasAudio: !!audio,
  };
}
