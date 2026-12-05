// Tốc độ đọc dùng chung cho nghe thử và tạo giọng; hai thanh kéo luôn giống nhau.
const sliders = [...document.querySelectorAll('.voiceSpeed')];
const clamp = (v) => Math.min(2, Math.max(0.7, Number(v) || 1));
let speed = clamp(localStorage.getItem('voiceSpeed'));

function show() {
  for (const slider of sliders) slider.value = speed;
  for (const label of document.querySelectorAll('.speedValue')) label.textContent = `${speed.toFixed(2).replace('.', ',')}×`;
}
for (const slider of sliders) {
  slider.oninput = () => {
    speed = clamp(slider.value);
    localStorage.setItem('voiceSpeed', speed);
    show();
  };
}
show();

export const voiceSpeed = () => speed;
// Đặt tốc độ đã lưu của dự án vừa mở.
export function setVoiceSpeed(value) {
  speed = clamp(value);
  localStorage.setItem('voiceSpeed', speed);
  show();
}
