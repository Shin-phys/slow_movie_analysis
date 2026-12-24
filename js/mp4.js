// MP4 / MOV の「目次」(moov) を読み、全コマの表示時刻 [s] を取り出す。
// iPhone のスロー動画もこの形式。映像そのものはここでは展開しない。

const text = (v, p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));

async function readMoov(file) {
  let pos = 0;
  while (pos + 8 <= file.size) {
    const head = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
    let size = head.getUint32(0);
    const type = text(head, 4);
    if (size === 1 && head.byteLength >= 16) size = Number(head.getBigUint64(8));
    if (size === 0) size = file.size - pos;
    if (size < 8) return null;
    if (type === 'moov') return new DataView(await file.slice(pos, pos + size).arrayBuffer());
    pos += size;
  }
  return null;
}

function children(v, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = v.getUint32(p), head = 8;
    if (size === 1) { size = Number(v.getBigUint64(p + 8)); head = 16; }
    if (size === 0) size = end - p;
    if (size < head || p + size > end) break;
    out.push({ type: text(v, p + 4), start: p + head, end: p + size });
    p += size;
  }
  return out;
}

const find = (v, box, ...path) =>
  path.reduce((b, name) => b && children(v, b.start, b.end).find(c => c.type === name), box);

const timescale = (v, box) => v.getUint32(box.start + (v.getUint8(box.start) === 1 ? 20 : 12));

// stts（各コマの長さ）と ctts（並べ替え）から、メディア時刻の一覧を作る
function mediaTimes(v, stbl) {
  const stts = find(v, stbl, 'stts'), ctts = find(v, stbl, 'ctts');
  const list = [];
  let t = 0, p = stts.start + 8;
  for (let n = v.getUint32(stts.start + 4); n > 0; n--, p += 8) {
    const count = v.getUint32(p), delta = v.getUint32(p + 4);
    for (let i = 0; i < count; i++) { list.push({ t, d: delta }); t += delta; }
  }
  if (ctts) {
    let i = 0;
    p = ctts.start + 8;
    for (let n = v.getUint32(ctts.start + 4); n > 0; n--, p += 8) {
      const count = v.getUint32(p), offset = v.getInt32(p + 4);
      for (let k = 0; k < count && i < list.length; k++) list[i++].t += offset;
    }
  }
  return list.sort((a, b) => a.t - b.t);
}

// elst（編集リスト）: 頭を切り詰めた動画などで、再生時刻とメディア時刻のずれを直す
function readEdits(v, trak, movieScale) {
  const elst = find(v, trak, 'edts', 'elst');
  if (!elst) return [];
  const long = v.getUint8(elst.start) === 1, out = [];
  let p = elst.start + 8, at = 0;
  for (let n = v.getUint32(elst.start + 4); n > 0; n--) {
    const dur = (long ? Number(v.getBigUint64(p)) : v.getUint32(p)) / movieScale;
    const media = long ? Number(v.getBigInt64(p + 8)) : v.getInt32(p + 4);
    p += long ? 20 : 12;
    if (media >= 0) out.push({ at, dur, media });
    at += dur;
  }
  return out;
}

// 音声の長さ [s]。スロー変換後の動画は、映像だけが引き伸ばされて音声より長くなる
function audioLength(v, moov) {
  const lengths = children(v, moov.start, moov.end).filter(b => b.type === 'trak').map(trak => {
    const hdlr = find(v, trak, 'mdia', 'hdlr'), mdhd = find(v, trak, 'mdia', 'mdhd');
    if (!hdlr || !mdhd || text(v, hdlr.start + 8) !== 'soun') return 0;
    const long = v.getUint8(mdhd.start) === 1;
    return (long ? Number(v.getBigUint64(mdhd.start + 24)) : v.getUint32(mdhd.start + 16)) / timescale(v, mdhd);
  });
  return Math.max(0, ...lengths);
}

// iPhoneが付ける印。0 は「スローで再生する動画」
function playbackIntent(v, moov) {
  const NAME = 'com.apple.quicktime.full-frame-rate-playback-intent';
  const meta = find(v, moov, 'meta');
  if (!meta) return null;
  const keys = find(v, meta, 'keys'), ilst = find(v, meta, 'ilst');
  if (!keys || !ilst) return null;
  let p = keys.start + 8;
  for (let i = 1, n = v.getUint32(keys.start + 4); i <= n; i++) {
    const size = v.getUint32(p);
    if (size < 8) return null;
    let name = '';
    for (let k = p + 8; k < p + size; k++) name += String.fromCharCode(v.getUint8(k));
    p += size;
    if (name !== NAME) continue;
    for (let q = ilst.start; q + 8 <= ilst.end; q += Math.max(8, v.getUint32(q))) {
      if (v.getUint32(q + 4) === i) return v.getUint8(q + v.getUint32(q) - 1);   // 値は最後の1バイト
    }
  }
  return null;
}

/** @returns {Promise<{times:number[], codec:string, audio:number, intent:number|null}|null>} 読めない形式なら null */
export async function readFrameTimes(file) {
  try {
    const v = await readMoov(file);
    if (!v) return null;
    const moov = { start: 8, end: v.byteLength };
    const movieScale = timescale(v, find(v, moov, 'mvhd'));
    let best = null;
    for (const trak of children(v, moov.start, moov.end).filter(b => b.type === 'trak')) {
      const hdlr = find(v, trak, 'mdia', 'hdlr');
      if (!hdlr || text(v, hdlr.start + 8) !== 'vide') continue;
      const stbl = find(v, trak, 'mdia', 'minf', 'stbl');
      const list = mediaTimes(v, stbl);
      if (!best || list.length > best.list.length) best = { trak, stbl, list };
    }
    if (!best || best.list.length < 2) return null;

    const scale = timescale(v, find(v, best.trak, 'mdia', 'mdhd'));
    const edits = readEdits(v, best.trak, movieScale);
    let times;
    if (edits.length) {
      times = [];
      for (const e of edits) {
        for (const f of best.list) {
          const from = (f.t - e.media) / scale;
          if (from + f.d / scale > 1e-6 && (e.dur === 0 || from < e.dur - 1e-6)) times.push(e.at + Math.max(0, from));
        }
      }
    } else {
      const first = best.list[0].t;
      times = best.list.map(f => (f.t - first) / scale);
    }
    const stsd = find(v, best.stbl, 'stsd');
    const codec = { avc1: 'H.264', avc3: 'H.264', hvc1: 'HEVC', hev1: 'HEVC', dvh1: 'HEVC' }[text(v, stsd.start + 12)] || text(v, stsd.start + 12);
    let audio = 0, intent = null;
    try { audio = audioLength(v, moov); intent = playbackIntent(v, moov); } catch {}
    return times.length > 1 ? { times, codec, audio, intent } : null;
  } catch (e) {
    console.warn('コマ時刻を読めませんでした', e);
    return null;
  }
}

/** コマ間隔のようす。とび（コマ落ち）は、ふだんの間隔の1.5倍を超えたもの */
export function analyse(times) {
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const median = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  const normal = gaps.filter(g => g < median * 1.6 && g > median * 0.4);
  const usual = normal.reduce((a, b) => a + b, 0) / normal.length;
  return {
    usual,
    fps: gaps.length / (times.at(-1) - times[0]),       // 全体の平均
    jumps: gaps.filter(g => g > usual * 1.5).length,
    longest: gaps.reduce((a, b) => Math.max(a, b), 0),
  };
}

/** スロー効果を焼き込んだ動画か。'yes' 確実 / 'maybe' 疑わしい / 'no' */
export function converted(table, fps) {
  if (fps >= 70) return 'no';
  const length = table.times.at(-1) - table.times[0];
  if (table.audio > 0 && table.audio < length * 0.9) return 'yes';
  return table.intent === 0 ? 'maybe' : 'no';
}
