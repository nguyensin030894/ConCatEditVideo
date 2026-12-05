// Tab Nhạc: lấy âm thanh từ link, nghe thử và ghép vào hàng Nhạc nền của video.
import { $, state, emit, api, busy, toast, uid, defaults, freeStart, snapFrame, videoLength, commit, select, formatTime } from './core.js';
import { pause } from './preview.js';
import { putMedia } from './panels.js';

const player = new Audio();
let playing = null; // { id, button, row }

function stop() {
  player.pause();
  if (!playing) return;
  playing.button.textContent = '▶';
  playing.row.classList.remove('playing');
  playing = null;
}
player.onended = stop;

const volume = $('#musicVolume');
volume.value = localStorage.getItem('musicVolume') || 0.2;
const showVolume = () => { $('#musicVolumeValue').textContent = `${Math.round(volume.value * 100)}%`; };
volume.oninput = () => { localStorage.setItem('musicVolume', volume.value); showVolume(); };
showVolume();

async function listen(id, button, row) {
  const same = playing?.id === id;
  stop();
  if (same) return;
  pause();
  const mine = (playing = { id, button, row });
  row.classList.add('playing');
  button.textContent = '…';
  player.src = `/api/music/${id}/audio`;
  try {
    await player.play();
    if (playing === mine) button.textContent = '⏸';
  } catch {
    if (playing !== mine) return;
    stop();
    toast('Không phát được bản nhạc này, hãy thử lại', true);
  }
}

async function use(track) {
  const project = state.project;
  const added = await api(`/api/projects/${project.id}/music/${track.id}`, { method: 'POST' });
  if (state.project !== project) return;
  const media = project.media.find((m) => m.id === added.id) || added;
  if (media === added) putMedia(added);
  stop();
  pause();
  if ($('#musicReplace').checked) project.clips = project.clips.filter((c) => c.track !== 'music');
  const wanted = $('#musicFill').checked && videoLength() ? videoLength() : media.duration;
  const clips = [];
  for (let done = 0; done < wanted - 0.05;) {
    const dur = Math.max(0.1, snapFrame(Math.min(media.duration, wanted - done)));
    const start = freeStart('music', clips.length ? clips.at(-1).start + clips.at(-1).dur : 0, dur);
    const clip = { ...defaults(), id: uid(), track: 'music', type: 'audio', mediaId: media.id, start, dur, volume: Number(volume.value) };
    project.clips.push(clip);
    clips.push(clip);
    done += dur;
  }
  // Nhạc tắt dần ở cuối cho êm.
  clips.at(-1).fadeOut = Math.min(2, Math.round(clips.at(-1).dur * 5) / 10);
  commit();
  select(clips[0].id);
  emit('media');
  toast(`Đã ghép nhạc "${track.name}" vào hàng Nhạc nền`);
}

function row(track) {
  const node = document.createElement('div');
  node.className = 'track';
  node.innerHTML = '<button title="Nghe thử">▶</button><div class="info"><span title="Bấm đúp để đổi tên"></span><span class="muted"></span></div><button class="ghost" title="Xóa khỏi thư viện">🗑</button><button title="Ghép vào video">+ Thêm</button>';
  const [play, remove, add] = node.querySelectorAll('button');
  const [name, length] = node.querySelectorAll('span');
  name.textContent = track.name;
  length.textContent = formatTime(track.duration);
  play.onclick = () => listen(track.id, play, node);
  add.onclick = () => busy(add, 'Đang thêm…', () => use(track));
  name.ondblclick = async () => {
    const next = prompt('Tên mới cho âm thanh này', track.name)?.trim();
    if (!next) return;
    try { await api(`/api/music/${track.id}`, { method: 'PUT', json: { name: next } }); await load(); }
    catch (e) { toast(e.message, true); }
  };
  remove.onclick = async () => {
    if (!confirm(`Xóa "${track.name}" khỏi thư viện? Video đã ghép âm thanh này không bị ảnh hưởng.`)) return;
    try { stop(); await api(`/api/music/${track.id}`, { method: 'DELETE' }); await load(); }
    catch (e) { toast(e.message, true); }
  };
  return node;
}

async function load() {
  try {
    const tracks = await api('/api/music');
    stop();
    $('#musicList').replaceChildren(...(tracks.length
      ? tracks.map(row)
      : [Object.assign(document.createElement('p'), { className: 'muted', textContent: 'Thư viện đang trống. Dán một link ở trên để lấy âm thanh.' })]));
  } catch (e) { toast(e.message, true); }
}

$('#musicGet').onclick = () => busy($('#musicGet'), 'Đang tải và tách âm thanh…', async () => {
  const url = $('#musicLink').value.trim();
  if (!url) throw new Error('Hãy dán link video');
  const added = await api('/api/music', { method: 'POST', json: { url } });
  $('#musicLink').value = '';
  await load();
  toast(`Đã lấy âm thanh "${added.name}". Bấm ▶ để nghe, + Thêm để ghép vào video.`);
});
$('#musicLink').onkeydown = (e) => { if (e.key === 'Enter') $('#musicGet').click(); };

// Rời tab Nhạc hoặc phát video thì dừng nghe thử.
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => (b.dataset.tab === 'music' ? load() : stop())));
$('#play').addEventListener('click', stop);
