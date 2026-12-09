// A magazine page: one idea at a time, huge numeral, the earlier ones kept as an index.
const PAPER = '#F1EBDD', INK = '#1B1A17', RED = '#C8402A', MUTED = '#8A8375', MARK = '#F4D35E';

export default {
  name: 'tap-chi',
  traits: {
    layout: 'trang tạp chí: hình trong khung vòm, MỘT ý lớn giữa trang với số khổng lồ, ý cũ thành mục lục',
    palette: 'giấy ngà, mực đen, đỏ gạch',
    type: 'Palatino, canh trái, đường kẻ mảnh',
    motion: 'lật trang kéo dọc, chữ trượt lên từ sau đường kẻ, hình phóng chậm',
    captions: 'chữ serif nhỏ, tô bút dạ quang lên chữ đang đọc',
  },
  fonts: { SerifB: 'palab.ttf', Serif: 'pala.ttf' },
  art: { O: '#C8402A', D: '#1B1A17', W: '#F1EBDD', G: '#CFC6B2', S: '#E3DBC8', T: '#7D8C8A', V: '#9A8F6A' },
  music: { style: 'lofi' },
  draw({ g, W, H, kit, img, t, dur, i, n, scene, active, age, words }) {
    g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
    // masthead and folio
    g.fillStyle = INK; g.fillRect(70, 150, 940, 4); g.fillRect(70, 162, 940, 1.5);
    g.font = '34px SerifB'; g.fillText(scene.tag, 70, 122);
    g.textAlign = 'right'; g.font = '34px Serif'; g.fillStyle = MUTED; g.fillText(`trang ${i + 1} / ${n}`, 1010, 122); g.textAlign = 'left';
    g.fillStyle = RED; g.fillRect(70, 162, 940 * (i + t / dur) / n, 6);

    const intro = !scene.cards.length;
    g.font = `${intro ? 112 : 78}px SerifB`;
    const title = kit.wrap(scene.title, 930), lh = intro ? 132 : 94;
    title.forEach((line, k) => {
      const y = 290 + k * lh, e = kit.ease((t - 0.1 - k * 0.1) / 0.45);
      g.save(); g.beginPath(); g.rect(0, y - lh + 22, W, lh + 6); g.clip();
      g.fillStyle = INK; g.fillText(line, 70, y + (1 - e) * lh); g.restore();
    });
    const top = 290 + (title.length - 1) * lh + 55;

    // picture in an arched window with a slow push-in
    const ah = intro ? 1450 - top : 560, aw = intro ? 860 : 720, ax = (W - aw) / 2;
    g.save();
    g.beginPath(); g.roundRect(ax, top, aw, ah, [aw / 2, aw / 2, 8, 8]); g.fillStyle = '#E3DBC8'; g.fill(); g.clip();
    const z = 1 + 0.07 * (t / dur);
    kit.contain(img, W / 2 - (aw - 60) * z / 2, top + ah / 2 + 40 - ah * z / 2, (aw - 60) * z, ah * z);
    g.restore();
    kit.box(ax - 14, top - 14, aw + 28, ah + 28, [aw / 2, aw / 2, 14, 14], null, INK, 2);

    if (!intro && active >= 0) {
      const y = top + ah + 60, e = kit.ease(age(active) / 0.35);
      g.save(); g.globalAlpha = e; g.translate(0, (1 - e) * 50);
      g.font = '230px SerifB'; g.fillStyle = RED; g.fillText(String(active + 1), 66, y + 170);
      g.font = '66px SerifB';
      const lines = kit.wrap(scene.cards[active], 740);
      g.fillStyle = INK;
      lines.forEach((l, k) => g.fillText(l, 270, y + (lines.length > 1 ? 74 : 112) + k * 78));
      g.restore();
      g.fillStyle = INK; g.fillRect(70, y + 205, 940, 2);
      // what was already covered
      g.font = '34px Serif'; g.fillStyle = MUTED;
      for (let k = 0; k < active; k++) {
        const col = k % 2, row = Math.floor(k / 2);
        const label = `${k + 1}. ${scene.cards[k]}`;
        kit.fit(label, 450, 34, 'Serif'); g.fillText(label, 70 + col * 490, y + 258 + row * 46);
      }
    }

    const cap = kit.caption(words, t, 6);
    g.font = '50px Serif';
    const rows = kit.rows(cap.words, 920);
    rows.forEach((row, r) => {
      const y = 1790 - (rows.length - 1 - r) * 66;
      for (const { word, x, width } of row.items) {
        const px = (W - row.width) / 2 + x;
        if (word === cap.active) { g.fillStyle = MARK; g.fillRect(px - 6, y - 32, width + 12, 44); }
        g.fillStyle = INK; g.fillText(word.w, px, y);
      }
    });

    // page turn: the new page is uncovered from the bottom up
    if (i && t < 0.32) {
      const edge = H * (1 - kit.ease(t / 0.32));
      g.fillStyle = '#D9D0BA'; g.fillRect(0, 0, W, edge);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, edge, W, 24);
    }
  },
};
