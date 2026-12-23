// 映像に貼り付くcm目盛りのグリッド。
// ものさしの目盛り2点（A・B）に合わせると、位置・大きさ・傾きが決まる。点は動画の画素で持つ。

const COLORS = {
  white: { line: '255,255,255', edge: 'rgba(0,0,0,.75)' },
  black: { line: '0,0,0', edge: 'rgba(255,255,255,.85)' },
  yellow: { line: '255,226,60', edge: 'rgba(0,0,0,.75)' },
};
const EVERY = [1, 2, 5, 10, 20, 50, 100];

export function setupGrid(stage, video, canvas, viewer, onChange) {
  const grips = ['a', 'b'].map(name => {
    const el = document.createElement('div');
    el.className = 'grip';
    el.innerHTML = '<i></i><b></b>';
    el.hidden = true;
    stage.append(el);
    let held = null;
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      const p = viewer.toScreen(grid[name]);
      held = { x: e.clientX - p.x, y: e.clientY - p.y };
    });
    el.addEventListener('pointermove', e => {
      if (!held) return;
      const p = viewer.toVideo({ x: e.clientX - held.x, y: e.clientY - held.y });
      grid[name] = [Math.max(0, Math.min(video.videoWidth, p.x)), Math.max(0, Math.min(video.videoHeight, p.y))];
      draw();
    });
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { if (held) { held = null; onChange(); } });
    return el;
  });

  const grid = { on: false, adjusting: false, a: [0, 0], b: [0, 1], va: 0, vb: 50, step: 1, color: 'white' };

  // 2点が重なっている・値が同じときは引けない
  function axes() {
    const a = viewer.toScreen(grid.a), b = viewer.toScreen(grid.b), dv = grid.vb - grid.va;
    if (!dv || Math.hypot(b.x - a.x, b.y - a.y) < 4) return null;
    const e = { x: (b.x - a.x) / dv, y: (b.y - a.y) / dv };        // 1 cm ぶんの画面上の向きと長さ
    let n = { x: e.y, y: -e.x };                                    // それに直角
    if (Math.abs(n.x) > Math.abs(n.y) ? n.x < 0 : n.y < 0) n = { x: -n.x, y: -n.y };
    return { a, e, n, cm: Math.hypot(e.x, e.y) };
  }

  function draw() {
    const w = stage.clientWidth, h = stage.clientHeight, r = devicePixelRatio || 1;
    canvas.hidden = !grid.on;
    grips.forEach(g => { g.hidden = !(grid.on && grid.adjusting); });
    if (!grid.on || !video.videoWidth || !w) return;
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(h * r);
    }
    placeGrips(w);
    const g = canvas.getContext('2d');
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    const ax = axes();
    if (!ax) return;

    // 見えている映像の範囲
    const p = viewer.toScreen([0, 0]), q = viewer.toScreen([video.videoWidth, video.videoHeight]);
    const box = { l: Math.max(0, p.x), t: Math.max(0, p.y), r: Math.min(w, q.x), b: Math.min(h, q.y) };
    if (box.r <= box.l || box.b <= box.t) return;
    g.save();
    g.beginPath();
    g.rect(box.l, box.t, box.r - box.l, box.b - box.t);
    g.clip();
    const color = COLORS[grid.color];
    const labels = [];
    family(g, ax, ax.e, ax.n, grid.va, box, color, labels);
    family(g, ax, ax.n, ax.e, 0, box, color, labels);

    g.font = '600 13px "Red Hat Mono", ui-monospace, monospace';
    g.lineJoin = 'round';
    g.lineWidth = 3.5;
    g.strokeStyle = color.edge;
    g.fillStyle = `rgb(${color.line})`;
    for (const t of labels) {
      g.textAlign = t.side ? 'left' : 'center';
      g.textBaseline = t.side ? 'middle' : 'top';
      g.strokeText(t.text, t.x, t.y);
      g.fillText(t.text, t.x, t.y);
    }
    g.restore();
  }

  // dir の向きに値が増えていく平行線の組。線そのものは along の向きに伸びる
  function family(g, ax, dir, along, base, box, color, labels) {
    const len2 = ax.cm * ax.cm;
    const corners = [[box.l, box.t], [box.r, box.t], [box.l, box.b], [box.r, box.b]]
      .map(([x, y]) => base + ((x - ax.a.x) * dir.x + (y - ax.a.y) * dir.y) / len2);
    const gap = grid.step * ax.cm;
    const every = EVERY.find(k => k * gap >= 30) || EVERY.at(-1);
    const thin = gap >= 5 ? 1 : EVERY.find(k => every % k === 0 && k * gap >= 5) || every;
    const from = Math.ceil(Math.min(...corners) / grid.step), to = Math.floor(Math.max(...corners) / grid.step);
    const side = Math.abs(dir.y) >= Math.abs(dir.x);
    const far = (box.r - box.l + box.b - box.t + Math.hypot(ax.a.x, ax.a.y)) * 2 / ax.cm + Math.abs(to - from) * grid.step;
    for (let k = from; k <= to; k++) {
      const strong = k % every === 0;
      if (!strong && k % thin) continue;
      const v = k * grid.step, x = ax.a.x + dir.x * (v - base), y = ax.a.y + dir.y * (v - base);
      const line = () => {
        g.beginPath();
        g.moveTo(x - along.x * far, y - along.y * far);
        g.lineTo(x + along.x * far, y + along.y * far);
        g.stroke();
      };
      if (strong) { g.lineWidth = 2.4; g.strokeStyle = color.edge.replace(/[\d.]+\)$/, '.28)'); line(); }
      g.lineWidth = strong ? 1.2 : .7;
      g.strokeStyle = `rgba(${color.line},${strong ? .9 : .5})`;
      line();
      if (!strong) continue;
      const text = String(Math.round(v * 100) / 100).replace('-', '−');
      if (side) {
        const lx = box.l + 4, ly = y + along.y / along.x * (lx - x);
        if (ly > box.t + 24 && ly < box.b - 6) labels.push({ side, text, x: lx, y: ly });
      } else {
        const ly = box.t + 4, lx = x + along.x / along.y * (ly - y);
        if (lx > box.l + 34 && lx < box.r - 10) labels.push({ side, text, x: lx, y: ly });
      }
    }
  }

  // つまみは指で点が隠れないよう横に離す
  function placeGrips(w) {
    [['a', 'va'], ['b', 'vb']].forEach(([name, value], k) => {
      const p = viewer.toScreen(grid[name]);
      grips[k].style.transform = `translate(${p.x}px,${p.y}px)`;
      grips[k].classList.toggle('flip', p.x < w / 2 - 20 ? p.x < 70 : p.x < w - 130);
      grips[k].lastChild.textContent = String(grid[value]);
    });
  }

  return {
    grid,
    draw,
    reset() {
      const w = video.videoWidth, h = video.videoHeight;
      Object.assign(grid, { on: false, adjusting: false, a: [w * .5, h * .2], b: [w * .5, h * .7], va: 0, vb: 50, step: 1, color: 'white' });
    },
    set(next) { Object.assign(grid, next); draw(); },
  };
}
