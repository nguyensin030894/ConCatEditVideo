// Everything happens inside a terminal: the title is a typed command, the points are log lines.
const BG = '#07090A', PANEL = '#0E1412', LINE = '#233029', GREEN = '#5CF2A0', AMBER = '#FFC857', TEXT = '#D8E6DD', DIM = '#66776D';

export default {
  name: 'cua-so-lenh',
  traits: {
    layout: 'cửa sổ terminal toàn màn hình, lệnh gõ ở trên, khung xem trước, nhật ký từng dòng',
    palette: 'nền đen, xanh neon, hổ phách',
    type: 'Consolas đơn cách',
    motion: 'gõ chữ từng ký tự, con trỏ nháy, hình quét hiện dần từ trên xuống, giật nhẹ khi đổi cảnh',
    captions: 'dòng trạng thái ở đáy kiểu phụ đề máy, chữ đang đọc đảo màu',
  },
  fonts: { Mono: 'consola.ttf', MonoB: 'consolab.ttf' },
  art: { O: '#5CF2A0', D: '#D8E6DD', W: '#0E1412', G: '#2E4038', S: '#18221E', T: '#4CC9F0', V: '#FFC857' },
  music: { style: 'chiptune', bpm: 118 },
  draw({ g, W, H, kit, img, t, T, dur, i, n, scene, active, age, words }) {
    g.fillStyle = BG; g.fillRect(0, 0, W, H);
    kit.box(36, 40, 1008, 1840, 24, PANEL, LINE, 3);
    ['#FF5F56', '#FFBD2E', '#27C93F'].forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.arc(80 + k * 38, 84, 12, 0, 7); g.fill(); });
    g.fillStyle = DIM; g.font = '30px Mono'; g.textAlign = 'center'; g.fillText('~/' + scene.tag.toLowerCase(), 540, 94); g.textAlign = 'left';
    g.fillStyle = LINE; g.fillRect(36, 128, 1008, 3);

    const cursor = Math.floor(T * 3) % 2 ? '▌' : ' ';
    const intro = !scene.cards.length;
    g.fillStyle = DIM; g.font = '34px Mono'; g.fillText('$ giai-thich', 76, 196);
    g.font = `${intro ? 80 : 60}px MonoB`;
    const lines = kit.wrap(scene.title, 920), lh = intro ? 104 : 78;
    let typed = Math.floor(Math.max(0, t - 0.08) * 48);
    g.fillStyle = GREEN;
    lines.forEach((l, k) => {
      const part = l.slice(0, Math.max(0, typed)), typing = typed >= 0 && typed < l.length;
      g.fillText(part + (typing || (k === lines.length - 1 && typed >= l.length) ? cursor : ''), 76, 290 + k * lh);
      typed -= l.length;
    });
    const top = 290 + (lines.length - 1) * lh + 60;

    // preview pane, scanned in
    const ph = intro ? 720 : 600, shown = kit.ease((t - 0.15) / 0.6);
    kit.box(76, top, 928, ph, 12, null, LINE, 3);
    g.fillStyle = DIM; g.font = '26px Mono'; g.fillText('preview.svg', 96, top + 40);
    g.save(); g.beginPath(); g.rect(80, top + 52, 920, (ph - 60) * shown); g.clip();
    kit.contain(img, 100, top + 60, 880, ph - 80);
    g.restore();
    if (shown < 1) { g.fillStyle = GREEN; g.fillRect(80, top + 52 + (ph - 60) * shown, 920, 4); }

    let y = top + ph + 80;
    if (intro) {
      const total = 24, done = Math.round(total * kit.clamp(t / (dur * 0.9)));
      g.font = '42px Mono'; g.fillStyle = AMBER; g.fillText(`[${'#'.repeat(done)}${'·'.repeat(total - done)}]`, 76, y);
      g.fillStyle = DIM; g.fillText(i ? 'hoàn tất.' : 'đang tải bài giải thích...', 76, y + 64);
    }
    scene.cards.forEach((text, k) => {
      const a = age(k);
      if (a <= 0) return;
      const on = k === active;
      g.font = '34px MonoB'; g.fillStyle = on ? AMBER : DIM; g.fillText(on ? '>' : '✓', 76, y);
      g.fillText(String(k + 1).padStart(2, '0'), 112, y);
      kit.fit(text, 800, 44, on ? 'MonoB' : 'Mono');
      g.fillStyle = on ? TEXT : '#93A79B';
      const part = text.slice(0, Math.floor(a * 60));
      g.fillText(part + (on ? cursor : ''), 184, y);
      y += 74;
    });

    // status line captions
    g.fillStyle = LINE; g.fillRect(36, 1660, 1008, 3);
    g.fillStyle = DIM; g.font = '28px Mono'; g.fillText(`[${i + 1}/${n}] đang đọc`, 76, 1706);
    const cap = kit.caption(words, t, 5);
    g.font = '46px MonoB';
    kit.rows(cap.words, 920).forEach((row, r) => {
      const yy = 1774 + r * 62;
      for (const { word, x, width } of row.items) {
        const on = word === cap.active;
        if (on) { g.fillStyle = GREEN; g.fillRect(76 + x - 5, yy - 40, width + 10, 54); }
        g.fillStyle = on ? BG : TEXT; g.fillText(word.w, 76 + x, yy);
      }
    });

    // scanlines, and a short glitch on each new scene
    g.fillStyle = 'rgba(0,0,0,0.16)';
    for (let s = (T * 40) % 6; s < H; s += 6) g.fillRect(0, s, W, 2);
    if (i && t < 0.16) {
      const rnd = kit.rand(i * 97 + Math.floor(t * 30) + 1);
      for (let k = 0; k < 14; k++) { g.fillStyle = k % 2 ? 'rgba(92,242,160,0.5)' : 'rgba(76,201,240,0.4)'; g.fillRect(rnd() * 600 - 100, rnd() * H, 300 + rnd() * 800, 6 + rnd() * 30); }
    }
  },
};
