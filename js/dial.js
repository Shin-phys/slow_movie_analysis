// 竹ものさし形のコマ送りダイヤル。1目盛り = 1コマ

const PITCH = 11;

export function setupDial(canvas, { count, current, marks, zero, go }) {
  let held = null, pos = null;

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, r = devicePixelRatio || 1;
    if (!w) return;
    if (canvas.width !== Math.round(w * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    const g = canvas.getContext('2d');
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    const n = count(), at = pos ?? current(), mid = w / 2;
    if (!n) return;
    const left = Math.max(0, mid - at * PITCH - 14), right = Math.min(w, mid + (n - 1 - at) * PITCH + 14);
    g.fillStyle = '#ecc873';
    g.fillRect(left, 0, right - left, h);
    g.fillStyle = 'rgba(120,70,10,.16)';
    g.fillRect(left, h - 5, right - left, 5);
    g.textAlign = 'left';
    g.font = '600 13px "Red Hat Mono", ui-monospace, monospace';
    const m = marks(), z = zero();
    for (let i = Math.max(0, Math.floor(at - mid / PITCH) - 3); i < n; i++) {
      const x = mid + (i - at) * PITCH;
      if (x > w + 30) break;
      const len = i % 10 === 0 ? 32 : i % 5 === 0 ? 18 : 13;
      g.fillStyle = '#2b1c0a';
      g.fillRect(x - (i % 10 === 0 ? 1 : .5), 0, i % 10 === 0 ? 2 : 1, len);
      if (i % 10 === 0) g.fillText(i, x + 4, 30);
      if (m.has(i) || i === z) {
        g.fillStyle = '#c8321f';
        g.beginPath();
        g.arc(x, h - 11, i === z ? 5 : 3.5, 0, 7);
        g.fill();
      }
    }
    g.fillStyle = '#c8321f';
    g.fillRect(mid - 1.25, 0, 2.5, h);
    g.beginPath();
    g.moveTo(mid - 8, 0); g.lineTo(mid + 8, 0); g.lineTo(mid, 10);
    g.fill();
  }

  canvas.addEventListener('pointerdown', e => {
    if (!count()) return;
    canvas.setPointerCapture(e.pointerId);
    held = { x: e.clientX, at: current() };
  });
  canvas.addEventListener('pointermove', e => {
    if (!held) return;
    pos = Math.max(0, Math.min(count() - 1, held.at - (e.clientX - held.x) / PITCH));
    go(Math.round(pos));
    draw();
  });
  const end = () => { held = null; pos = null; draw(); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  new ResizeObserver(draw).observe(canvas);
  document.fonts?.ready.then(draw);
  return draw;
}
