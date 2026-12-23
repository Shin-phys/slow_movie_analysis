// 竹ものさし形のコマ送りダイヤルと、動画全体を1本で表す帯。
// 帯で大まかに飛び、ダイヤルで細かく合わせる。

const PITCH = 11;                                     // 1コマあたりの幅 [px]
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
  let pos = null;                                     // pos: 指で動かしている間の位置（小数）
  const at = () => pos ?? current();

  function drawDial() {
    const { g, w, h } = prepare(dial), n = count(), mid = w / 2, c = at();
    if (!n || !w) return;
    const X = i => mid + (i - c) * PITCH;
    const left = Math.max(0, X(0) - 14), right = Math.min(w, X(n - 1) + 14);
    g.fillStyle = BAMBOO;
    g.fillRect(left, 0, right - left, h);
    g.fillStyle = 'rgba(120,70,10,.16)';
    g.fillRect(left, h - 5, right - left, 5);

    g.textAlign = 'left';
    g.font = '600 13px "Red Hat Mono", ui-monospace, monospace';
    g.fillStyle = INK;
    for (let i = Math.max(0, Math.floor(c - (mid + 60) / PITCH)); i < n && X(i) < w + 30; i++) {
      const x = X(i), big = i % 10 === 0;
      g.fillRect(x - (big ? 1 : .5), 0, big ? 2 : 1, big ? 32 : i % 5 === 0 ? 18 : 13);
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
  const PAD = 28;                                     // 画面の端は「戻る」のスワイプと重なるので空ける
  function drawBar() {
    const { g, w, h } = prepare(bar), n = count();
    if (!n || !w) return;
    const X = i => PAD + i / (n - 1) * (w - PAD * 2), y = h / 2, c = at();
    g.lineCap = 'round';
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(150,110,50,.32)';
    g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(n - 1), y); g.stroke();
    // ダイヤルに見えている範囲
    const reach = dial.clientWidth / 2 / PITCH;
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

  // ---- ダイヤル: なぞった分だけ送る ----
  let held = null;
  dial.addEventListener('pointerdown', e => {
    if (!count() || held) return;
    dial.setPointerCapture(e.pointerId);
    held = { id: e.pointerId, x: e.clientX, at: at() };
  });
  dial.addEventListener('pointermove', e => {
    if (held?.id === e.pointerId) moveTo(held.at - (e.clientX - held.x) / PITCH);
  });
  for (const n of ['pointerup', 'pointercancel']) dial.addEventListener(n, e => {
    if (held?.id !== e.pointerId) return;
    held = null;
    pos = null;
    draw();
  });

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
  return { draw };
}
