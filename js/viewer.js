// 映像の拡大・移動と、目盛りを読むための横線

export function setupViewer(stage, video, line, onMove) {
  let scale = 1, x = 0, y = 0;
  const touches = new Map();
  let start = null, lastTap = 0;

  const apply = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    scale = Math.max(1, Math.min(12, scale));
    x = Math.min(0, Math.max(w * (1 - scale), x));
    y = Math.min(0, Math.max(h * (1 - scale), y));
    video.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
    stage.classList.toggle('zoomed', scale > 1);
    onMove();
  };
  const zoomAt = (cx, cy, next) => {
    next = Math.max(1, Math.min(12, next));
    x = cx - (cx - x) * next / scale;
    y = cy - (cy - y) * next / scale;
    scale = next;
    apply();
  };
  const local = e => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const snapshot = () => {
    const p = [...touches.values()];
    const c = { x: (p[0].x + (p[1] || p[0]).x) / 2, y: (p[0].y + (p[1] || p[0]).y) / 2 };
    start = { c, d: p[1] ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, scale, x, y };
  };

  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button, select, .line, .grip')) return;
    stage.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, local(e));
    snapshot();
    if (touches.size === 1) {
      if (e.timeStamp - lastTap < 300) { const p = local(e); zoomAt(p.x, p.y, scale > 1 ? 1 : 4); snapshot(); lastTap = 0; }
      else lastTap = e.timeStamp;
    } else lastTap = 0;
  });
  stage.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, local(e));
    const p = [...touches.values()], s = start;
    const c = { x: (p[0].x + (p[1] || p[0]).x) / 2, y: (p[0].y + (p[1] || p[0]).y) / 2 };
    if (p[1] && s.d) scale = Math.max(1, Math.min(12, s.scale * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / s.d));
    x = c.x - (s.c.x - s.x) * scale / s.scale;
    y = c.y - (s.c.y - s.y) * scale / s.scale;
    apply();
  });
  const up = e => { if (touches.delete(e.pointerId) && touches.size) snapshot(); };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', e => {
    if (!e.ctrlKey && scale === 1) return;
    e.preventDefault();
    const p = local(e);
    zoomAt(p.x, p.y, scale * Math.exp(-e.deltaY / 300));
  }, { passive: false });
  new ResizeObserver(apply).observe(stage);

  // 横線
  let grab = null;
  line.addEventListener('pointerdown', e => {
    line.setPointerCapture(e.pointerId);
    grab = local(e).y - line.offsetTop;
  });
  line.addEventListener('pointermove', e => {
    if (grab === null) return;
    const h = stage.clientHeight;
    line.style.top = Math.max(0, Math.min(h, local(e).y - grab)) / h * 100 + '%';
  });
  for (const n of ['pointerup', 'pointercancel']) line.addEventListener(n, () => { grab = null; });

  // 動画の画素 ⇔ 画面上の位置（映像は枠の中央に全体が収まるように置かれている）
  const fit = () => {
    const w = stage.clientWidth, h = stage.clientHeight, vw = video.videoWidth || 1, vh = video.videoHeight || 1;
    const k = Math.min(w / vw, h / vh);
    return { k: k * scale, x: x + (w - vw * k) / 2 * scale, y: y + (h - vh * k) / 2 * scale };
  };

  return {
    toScreen: ([px, py]) => { const f = fit(); return { x: f.x + px * f.k, y: f.y + py * f.k }; },
    toVideo: p => { const f = fit(); return { x: (p.x - f.x) / f.k, y: (p.y - f.y) / f.k }; },
    zoom: k => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, scale * k),
    reset: () => { scale = 1; x = y = 0; apply(); },
  };
}
