// 竹ものさし形のコマ送りダイヤルと、動画全体を1本で表す帯。
// 帯で大まかに飛び、ダイヤルで細かく合わせる。ダイヤルはピンチで縮尺が変わる。

const NORMAL = 11, WIDEST = 26;                       // 1コマあたりの幅 [px]
const STEPS = [1, 5, 10, 50, 100, 500, 1000, 5000, 10000];
const RED = '#c8321f', INK = '#2b1c0a', BAMBOO = '#ecc873';

function prepare(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, r = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
  }
  const g = canvas.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

const dot = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };

export function setupDial(dial, bar, { count, current, marks, zero, go }) {
  let pitch = NORMAL, pos = null;                     // pos: 指で動かしている間の位置（小数）
  const at = () => pos ?? current();

  // いちばん縮めると、動画全体がダイヤルの幅に収まる
  const clampPitch = p => Math.max(Math.min(NORMAL, (dial.clientWidth - 40) / Math.max(1, count() - 1)), Math.min(WIDEST, p));

  function drawDial() {
    const { g, w, h } = prepare(dial), n = count(), mid = w / 2, c = at();
    if (!n || !w) return;
    const X = i => mid + (i - c) * pitch;
    const left = Math.max(0, X(0) - 14), right = Math.min(w, X(n - 1) + 14);
    g.fillStyle = BAMBOO;
    g.fillRect(left, 0, right - left, h);
    g.fillStyle = 'rgba(120,70,10,.16)';
    g.fillRect(left, h - 5, right - left, 5);

    // 目盛りの細かさは縮尺に合わせる
    const fine = STEPS.find(s => s * pitch >= 5) || STEPS.at(-1);
    const label = STEPS.find(s => s >= fine * 2 && s * pitch >= 46) || STEPS.at(-1);
    const half = label / 2 % fine === 0 ? label / 2 : 0;
    g.textAlign = 'left';
    g.font = '600 13px "Red Hat Mono", ui-monospace, monospace';
    g.fillStyle = INK;
    const first = Math.max(0, Math.ceil((c - (mid + 60) / pitch) / fine) * fine);
    for (let i = first; i < n && X(i) < w + 30; i += fine) {
      const x = X(i), big = i % label === 0;
      g.fillRect(x - (big ? 1 : .5), 0, big ? 2 : 1, big ? 32 : half && i % half === 0 ? 18 : 13);
      if (big) g.fillText(i, x + 4, 30);
    }
    g.fillStyle = RED;
    for (const i of marks()) dot(g, X(i), h - 11, 3.5);
    dot(g, X(zero()), h - 11, 5);
    g.fillRect(mid - 1.25, 0, 2.5, h);
    g.beginPath();
    g.moveTo(mid - 8, 0); g.lineTo(mid + 8, 0); g.lineTo(mid, 10);
    g.fill();
  }

  // 帯: 両端が最初と最後のコマ
  const PAD = 16;
  function drawBar() {
    const { g, w, h } = prepare(bar), n = count();
    if (!n || !w) return;
    const X = i => PAD + i / (n - 1) * (w - PAD * 2), y = h / 2, c = at();
    g.lineCap = 'round';
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(150,110,50,.32)';
    g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(n - 1), y); g.stroke();
    // ダイヤルに見えている範囲
    const reach = dial.clientWidth / 2 / pitch;
    g.strokeStyle = BAMBOO;
    g.beginPath(); g.moveTo(X(Math.max(0, c - reach)), y); g.lineTo(X(Math.min(n - 1, c + reach)), y); g.stroke();
    g.fillStyle = RED;
    for (const i of marks()) dot(g, X(i), y, 2.5);
    dot(g, X(zero()), y, 4);
    g.fillStyle = RED;
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath(); g.roundRect(X(c) - 6, y - 14, 12, 28, 6); g.fill(); g.stroke();
  }

  const draw = () => { drawDial(); drawBar(); };
  const moveTo = p => {
    pos = Math.max(0, Math.min(count() - 1, p));
    go(Math.round(pos));
    draw();
  };

  // ---- ダイヤル: 1本指で送る、2本指で縮尺、ダブルタップで元の縮尺 ----
  const touches = new Map();
  let start = null, lastTap = 0;
  const begin = () => {
    const x = [...touches.values()];
    start = { x: x[0], at: at(), pitch, spread: x.length > 1 ? Math.max(20, Math.abs(x[0] - x[1])) : 0, moving: false };
  };
  dial.addEventListener('pointerdown', e => {
    if (!count() || touches.size > 1) return;
    dial.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, e.clientX);
    begin();
    if (touches.size === 1 && e.timeStamp - lastTap < 300) { pitch = NORMAL; lastTap = 0; draw(); }
    else lastTap = touches.size === 1 ? e.timeStamp : 0;
  });
  dial.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, e.clientX);
    const x = [...touches.values()];
    if (x.length > 1) {
      pitch = clampPitch(start.pitch * Math.max(20, Math.abs(x[0] - x[1])) / start.spread);
      draw();
      return;
    }
    const dx = x[0] - start.x;
    if (!start.moving) {                              // 2本目の指を置くまでのわずかな動きは無視する
      if (Math.abs(dx) < 4) return;
      start.moving = true;
      start.x = x[0];
      lastTap = 0;
      return;
    }
    moveTo(start.at - dx / pitch);
  });
  const end = e => {
    if (!touches.delete(e.pointerId)) return;
    if (touches.size) { begin(); return; }
    pos = null;
    draw();
  };
  dial.addEventListener('pointerup', end);
  dial.addEventListener('pointercancel', end);
  dial.addEventListener('wheel', e => {
    if (!e.ctrlKey || !count()) return;               // PCのトラックパッドのピンチ
    e.preventDefault();
    pitch = clampPitch(pitch * Math.exp(-e.deltaY / 100));
    draw();
  }, { passive: false });

  // ---- 帯: 触れた所へ飛ぶ ----
  let sliding = false;
  const slide = e => {
    const r = bar.getBoundingClientRect();
    moveTo(Math.round((e.clientX - r.left - PAD) / (r.width - PAD * 2) * (count() - 1)));
  };
  bar.addEventListener('pointerdown', e => {
    if (!count()) return;
    bar.setPointerCapture(e.pointerId);
    sliding = true;
    slide(e);
  });
  bar.addEventListener('pointermove', e => { if (sliding) slide(e); });
  for (const n of ['pointerup', 'pointercancel']) bar.addEventListener(n, () => { sliding = false; pos = null; draw(); });

  new ResizeObserver(draw).observe(dial);
  document.fonts?.ready.then(draw);
  return { draw, reset() { pitch = NORMAL; pos = null; draw(); } };
}
