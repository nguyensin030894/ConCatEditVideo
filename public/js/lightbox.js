// Bấm vào hình nào ở trang Video AI, hộp thoại hay trang sản phẩm thì hình đó phóng to ra giữa màn hình để xem rõ.
// Bấm bất kỳ đâu hoặc nhấn Esc để đóng. Thư viện media và timeline không bị ảnh hưởng vì ở đó bấm vào hình có việc khác.
const box = Object.assign(document.createElement('dialog'), { id: 'lightbox' });
const big = document.createElement('img');
big.alt = '';
// Ảnh có data-video là hình đại diện của một clip: bấm vào thì mở clip để xem (có điều khiển phát, dừng, tua).
const clip = Object.assign(document.createElement('video'), { controls: true, loop: false, playsInline: true });
clip.hidden = true;
box.append(big, clip);
document.body.append(box);
box.addEventListener('click', (e) => { if (e.target !== clip) box.close(); });
box.addEventListener('close', () => { clip.pause(); clip.removeAttribute('src'); clip.load(); });

// Ô video của cảnh Flow: bấm thì mở clip ở giữa màn hình.
document.addEventListener('click', (e) => {
  const thumb = e.target;
  if (!(thumb instanceof HTMLVideoElement) || !thumb.classList.contains('auClip')) return;
  e.preventDefault();
  big.hidden = true;
  clip.hidden = false;
  clip.src = thumb.src;
  clip.play().catch(() => {});
  if (!box.open) box.showModal();
});

document.addEventListener('click', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || img.closest('#lightbox') || !img.closest('#autoPage, dialog, #productPage')) return;
  if (img.closest('a, button') || !img.src || (img.naturalWidth < 64 && !img.dataset.video)) return;
  e.preventDefault();
  const video = img.dataset.video;
  big.hidden = !!video;
  clip.hidden = !video;
  if (video) { clip.src = video; clip.play().catch(() => {}); } else big.src = img.currentSrc || img.src;
  if (!box.open) box.showModal();
});
