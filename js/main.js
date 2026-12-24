import { readFrameTimes, analyse, converted } from './mp4.js';
import { FramePlayer } from './player.js';
import { setupViewer } from './viewer.js';
import { setupDial } from './dial.js';
import { setupGrid } from './grid.js';

const $ = id => document.getElementById(id);
const SAMPLE = { url: 'sample/sample.mp4', zero: 24, at: 60, marks: [[24, '0.0'], [36, '1.2'], [48, '4.9'], [60, '11.0'], [72, '19.6']],
  grid: { a: [190, 70], b: [190, 1070], va: 0, vb: 50 } };

const state = { zero: 0, marks: [], stats: null, key: null, confirmed: true, sample: false };
let url = null, job = 0;

const player = new FramePlayer($('video'), (i, ok) => { state.confirmed = ok || i === 0; showFrame(); });
const viewer = setupViewer($('stage'), $('video'), $('line'), () => gridView?.draw());
const gridView = setupGrid($('stage'), $('video'), $('grid'), viewer, () => save());
const dial = setupDial($('dial'), $('bar'), {
  count: () => player.times.length,
  current: () => player.target,
  marks: () => new Set(state.marks.map(m => m.i)),
  zero: () => state.zero,
  go: i => player.go(i),
});

// ---- 時刻 -------------------------------------------------------------
// 動画に記録された各コマの時刻だけを使う。コマ数やfpsからは計算しない
const seconds = i => player.times[i] - player.times[state.zero];
const measurable = () => state.stats?.slow !== 'yes';
const fmt = t => (Math.round(t * 1000) / 1000 + 0).toFixed(3).replace('-', '−');

function showFrame() {
  const i = player.index;
  if (!player.times.length || i < 0) return;
  $('time').textContent = measurable() ? fmt(seconds(i)) : '−.−−−';
  $('frame').textContent = `コマ ${i} / ${player.last}`;
  $('unsure').hidden = state.confirmed;
  $('delta').textContent = !measurable() ? '時刻は測れません' : i > 0 ? `前のコマから ${((player.times[i] - player.times[i - 1]) * 1000).toFixed(2)} ms` : '最初のコマ';
  for (const tr of $('rows').children) tr.classList.toggle('on', Number(tr.dataset.i) === i);
  dial.draw();
}

function showInfo(codec) {
  const s = state.stats, v = $('video'), ms = t => (t * 1000).toFixed(1);
  $('info').textContent = `平均 ${s.fps.toFixed(1)} fps、` +
    (s.jumps ? `コマ間隔は一定でない（${ms(s.usual)}〜${ms(s.longest)} ms、とび ${s.jumps}か所）` : `コマ間隔は一定（${(s.usual * 1000).toFixed(2)} ms）`) +
    `。${codec} ${v.videoWidth}×${v.videoHeight}`;
}

function showWarning() {
  const s = state.stats;
  let bad = '', note = '';
  if (s.guess) bad = 'この形式はコマごとの時刻を読み取れません。30 fpsと仮定しているので、時刻は目安です。MOVかMP4の動画を選んでください。';
  else if (s.slow === 'yes') bad = 'スロー効果を焼き込んだ、変換後の動画です。コマが間引かれているため、時刻は測れません。下の手順で原本を書き出して、選び直してください。';
  else if (s.slow === 'maybe') bad = 'スロー効果を焼き込んだ、変換後の動画かもしれません。その場合、時刻は正しくありません。スローで撮ったものなら、下の手順で原本を書き出して、選び直してください。';
  else if (s.jumps) note = 'コマ間隔が一定ではありません。表示する時刻は各コマの記録値なので、そのまま使えます。コマ数から時間を計算しないでください。';
  $('warn').textContent = bad || note;
  $('warn').classList.toggle('mild', !bad);
  $('warn').hidden = !(bad || note);
  $('zero').disabled = $('mark').disabled = s.slow === 'yes';
}

// ---- 記録 -------------------------------------------------------------
const number = text => {
  const s = text.normalize('NFKC').replace(/[−ー,]/g, c => c === ',' ? '.' : '-').trim();
  return s && Number.isFinite(Number(s)) ? Number(s) : null;
};
const position = m => number(m.y);

// ひとつ前に位置を読んだコマからの平均の速度 [m/s]
function velocity(k) {
  const y = position(state.marks[k]);
  if (y === null) return '';
  for (let j = k - 1; j >= 0; j--) {
    const y0 = position(state.marks[j]);
    if (y0 !== null) return ((y - y0) / 100 / (seconds(state.marks[k].i) - seconds(state.marks[j].i))).toFixed(2).replace('-', '−');
  }
  return '';
}

function showRows() {
  $('rows').replaceChildren(...state.marks.map((m, k) => {
    const tr = document.createElement('tr');
    tr.dataset.i = m.i;
    const cells = [0, 1, 2, 3].map(() => tr.appendChild(document.createElement('td')));
    const jump = Object.assign(document.createElement('button'), { type: 'button', className: 'jump', textContent: fmt(seconds(m.i)) });
    jump.onclick = () => player.go(m.i);
    const input = Object.assign(document.createElement('input'), { id: `y${m.i}`, inputMode: 'decimal', value: m.y, autocomplete: 'off' });
    input.setAttribute('aria-label', `${fmt(seconds(m.i))}秒の位置 cm`);
    input.oninput = () => { m.y = input.value; showVelocities(); save(); };
    const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '✕' });
    del.setAttribute('aria-label', `${fmt(seconds(m.i))}秒の記録を消す`);
    del.onclick = () => { state.marks.splice(k, 1); refresh(); save(); };
    cells[0].append(jump); cells[1].append(input); cells[2].textContent = velocity(k); cells[3].append(del);
    return tr;
  }));
  $('note').textContent = state.sample ? '見本の動画は、9.80 m/s²で落ちる球をCGで作ったものです。位置は球の下端を読んでいます。'
    : state.marks.length ? '時刻を押すと、そのコマへ戻ります。' : '「このコマを記録」を押すと、時刻がここに並びます。位置はものさしの目盛りを読んで入力します。';
}
const showVelocities = () => [...$('rows').children].forEach((tr, k) => { tr.children[2].textContent = velocity(k); });

function refresh() { showRows(); showFrame(); }

function save() {
  if (!state.key) return;
  try { localStorage.setItem(state.key, JSON.stringify({ zero: state.zero, marks: state.marks, grid: { ...gridView.grid, adjusting: false } })); } catch {}
}
function restore() {
  try {
    const d = JSON.parse(localStorage.getItem(state.key));
    if (!d) return;
    const ok = i => Number.isInteger(i) && i >= 0 && i <= player.last;
    if (ok(d.zero)) state.zero = d.zero;
    state.marks = (d.marks || []).filter(m => ok(m.i)).map(m => ({ i: m.i, y: String(m.y ?? '') }));
    const g = d.grid, point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
    if (g && point(g.a) && point(g.b) && [g.va, g.vb, g.step].every(Number.isFinite) && g.step > 0 && ['white', 'black', 'yellow'].includes(g.color)) {
      gridView.set({ on: !!g.on, a: g.a, b: g.b, va: g.va, vb: g.vb, step: g.step, color: g.color });
    }
  } catch {}
}

// ---- 動画を開く -------------------------------------------------------
async function open(file, sample) {
  const mine = ++job;
  $('msg').textContent = '動画を読み込んでいます';
  $('warn').hidden = true;
  $('dump').hidden = true;
  $('info').textContent = '';
  Object.assign(state, { zero: 0, marks: [], stats: null, sample: !!sample, key: sample ? null : `koma:${file.name}:${file.size}` });
  viewer.reset();
  gridView.set({ on: false, adjusting: false });
  showGrid();
  const old = url;
  url = URL.createObjectURL(file);
  try {
    const [table] = await Promise.all([readFrameTimes(file), player.open(url)]);
    if (mine !== job) return;
    let times = table?.times;
    if (!times) {
      const n = Math.max(2, Math.floor($('video').duration * 30) || 2);
      times = Array.from({ length: n }, (_, i) => i / 30);
    }
    state.stats = { ...analyse(times), guess: !table, slow: 'no' };
    if (table) state.stats.slow = converted(table, state.stats.fps);
    await player.setTimes(times);
    if (mine !== job) return;
    gridView.reset();
    if (sample) {
      gridView.set(sample.grid);
      state.zero = sample.zero;
      state.marks = sample.marks.map(([i, y]) => ({ i, y }));
      player.go(sample.at);
    } else if (measurable()) restore();
    showGrid();
    $('msg').textContent = '';
    showInfo(table?.codec || '形式不明');
    showWarning();
    refresh();
  } catch (e) {
    if (mine !== job) return;
    console.warn(e);
    player.times = [];
    $('msg').textContent = 'この動画は開けませんでした。別の動画を選んでください。';
    $('time').textContent = '0.000';
    $('frame').textContent = 'コマ –';
    $('delta').textContent = '';
    showRows();
    dial.draw();
  } finally {
    if (old) URL.revokeObjectURL(old);
  }
}

$('file').onchange = e => { const f = e.target.files[0]; if (f) open(f); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) open(f); });

// ---- ボタン -----------------------------------------------------------
for (const b of document.querySelectorAll('[data-step]')) {
  const go = () => player.step(Number(b.dataset.step));
  let wait = 0, repeat = 0;
  const stop = () => { clearTimeout(wait); clearInterval(repeat); };
  b.addEventListener('pointerdown', () => {
    stop();
    go();
    wait = setTimeout(() => { repeat = setInterval(() => { if (!player.busy) go(); }, 60); }, 400);
  });
  for (const e of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(e, stop);
  b.addEventListener('click', e => { if (e.detail === 0) go(); });   // キーボード・読み上げ操作
  b.addEventListener('contextmenu', e => e.preventDefault());
}
// 両端のボタン（とShift＋←→）で送るコマ数
function setJump(n) {
  $('jump').value = n;
  $('back').dataset.step = -n;
  $('back').textContent = `−${n}`;
  $('back').setAttribute('aria-label', `${n}コマ戻る`);
  $('ahead').dataset.step = n;
  $('ahead').textContent = `＋${n}`;
  $('ahead').setAttribute('aria-label', `${n}コマ進む`);
}
let jump = 10;
try { jump = Number(localStorage.getItem('koma-jump')); } catch {}
setJump(jump >= 3 && jump <= 10 && Number.isInteger(jump) ? jump : 10);
$('jump').onchange = e => {
  setJump(Number(e.target.value));
  try { localStorage.setItem('koma-jump', e.target.value); } catch {}
};
addEventListener('keydown', e => {
  if (e.target.closest('input,select,textarea')) return;
  const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (d) { e.preventDefault(); player.step(d * (e.shiftKey ? Number($('jump').value) : 1)); }
});

$('zero').onclick = () => { if (player.times.length) { state.zero = player.index; refresh(); save(); } };
$('mark').onclick = () => {
  const i = player.index;
  if (!player.times.length || player.busy || state.marks.some(m => m.i === i)) return;
  state.marks.push({ i, y: '' });
  state.marks.sort((a, b) => a.i - b.i);
  refresh();
  save();
};

// 「全部消す」は一度だけ取り消せる
let undo = null;
$('clear').onclick = () => {
  if (undo) { state.marks = undo.marks; clearTimeout(undo.timer); undo = null; $('clear').textContent = '全部消す'; }
  else if (state.marks.length) {
    undo = { marks: state.marks, timer: setTimeout(() => { undo = null; $('clear').textContent = '全部消す'; }, 6000) };
    state.marks = [];
    $('clear').textContent = '元に戻す';
  }
  refresh();
  save();
};

$('copy').onclick = async () => {
  if (!state.marks.length) return;
  const plain = s => String(s).replace('−', '-');
  const tsv = ['コマ\t時刻[s]\t位置[cm]\t平均の速度[m/s]',
    ...state.marks.map((m, k) => [m.i, plain(fmt(seconds(m.i))), position(m) ?? '', plain(velocity(k))].join('\t'))].join('\n');
  try {
    await navigator.clipboard.writeText(tsv);
    $('copy').textContent = 'コピーしました';
    setTimeout(() => { $('copy').textContent = '表をコピー'; }, 1800);
  } catch {
    $('dump').hidden = false;
    $('dump').value = tsv;
    $('dump').select();
  }
};

$('play').onclick = () => {
  if (player.playing) { player.pause(); return; }
  player.play(Number($('rate').value));
  if (player.playing) $('play').textContent = '停止';
};
player.onPause = () => { $('play').textContent = '再生'; };
$('rate').onchange = e => { if (player.playing) $('video').playbackRate = Number(e.target.value); };
$('zoomIn').onclick = () => viewer.zoom(1.6);
$('zoomOut').onclick = () => viewer.zoom(1 / 1.6);
$('lineBtn').onclick = () => {
  $('line').hidden = !$('line').hidden;
  $('lineBtn').setAttribute('aria-pressed', String(!$('line').hidden));
};

// ---- グリッド ---------------------------------------------------------
function showGrid() {
  const g = gridView.grid;
  $('gridBtn').setAttribute('aria-pressed', String(g.on));
  $('gridBtn').setAttribute('aria-expanded', String(g.adjusting));
  $('gridPanel').hidden = !g.adjusting;
  $('gridBad').hidden = true;
  $('gridA').value = g.va;
  $('gridB').value = g.vb;
  $('gridStep').value = g.step;
  $('gridColor').value = g.color;
  gridView.draw();
}
const setGrid = next => { gridView.set(next); showGrid(); save(); };
$('gridBtn').onclick = () => { if (player.times.length) setGrid(gridView.grid.adjusting ? { adjusting: false } : { on: true, adjusting: true }); };
$('gridDone').onclick = () => setGrid({ adjusting: false });
$('gridOff').onclick = () => setGrid({ on: false, adjusting: false });
$('gridStep').onchange = e => setGrid({ step: Number(e.target.value) });
$('gridColor').onchange = e => setGrid({ color: e.target.value });
$('gridA').oninput = $('gridB').oninput = () => {
  const va = number($('gridA').value), vb = number($('gridB').value);
  const ok = va !== null && vb !== null && va !== vb;
  $('gridBad').hidden = ok || va === null || vb === null;
  if (ok) { gridView.set({ va, vb }); save(); }
};

// ---- 見本 -------------------------------------------------------------
showRows();
fetch(SAMPLE.url).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
  .then(b => { if (!job) open(new File([b], 'sample.mp4', { type: 'video/mp4' }), SAMPLE); })
  .catch(() => { if (!job) $('msg').textContent = '「動画を選ぶ」から始めてください'; });
