// コマ単位で動画を動かす部分。
// 目的のコマの「まん中の時刻」へ移動し、実際に画面へ出たコマの時刻をブラウザに確認する。

const wait = ms => new Promise(r => setTimeout(r, ms));

export class FramePlayer {
  constructor(video, onFrame) {
    this.video = video;
    this.onFrame = onFrame;      // (index, confirmed) => void
    this.times = [];
    this.index = 0;
    this.target = 0;
    this.offset = 0;
    this.busy = false;
    this.playing = false;
    this.token = 0;
    this.misses = 0;             // 移動しても表示コマの通知が来なかった回数（続けて）
    this.canConfirm = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  }

  async open(url) {
    this.pause();
    this.token++;
    this.busy = false;
    this.times = [];
    const v = this.video;
    await new Promise((ok, ng) => {
      v.onloadeddata = ok;
      v.onerror = () => ng(new Error('decode'));
      v.src = url;
      v.load();
      // iPhone は一度再生を始めないと最初のコマを用意しないことがある
      v.play().catch(() => {});
    });
    v.onloadeddata = v.onerror = null;
    v.pause();
    await new Promise(r => setTimeout(r, 120));   // 再生の余韻のコマが出終わるのを待つ
  }

  async setTimes(times) {
    this.times = times;
    this.offset = 0;
    this.index = this.target = 0;
    this.offset = await this.measureOffset();
    const shown = await this.seekTo(0);
    this.onFrame(0, shown !== null);
  }

  // ブラウザの時刻の原点が、目次から求めた原点とずれていないかを調べる。
  // 古いコマの通知を拾うと全体がずれるので、離れたコマを挟んで3回測り、一致したときだけ採用する。
  async measureOffset() {
    const mid = this.times.length >> 1, seen = [];
    for (let k = 0; k < 3; k++) {
      await this.seekTo(mid);
      const t = await this.seekTo(0, 0);
      if (t === null) return 0;
      seen.push(t - this.times[0]);
    }
    const agree = Math.max(...seen) - Math.min(...seen) < this.gap(0) / 4;
    return agree && Math.abs(seen[0]) > 1e-4 ? seen[0] : 0;
  }

  get last() { return this.times.length - 1; }

  gap(i) {
    const a = Math.min(i, this.last - 1);
    return this.times[a + 1] - this.times[a];
  }

  nearest(t) {
    const a = this.times;
    let lo = 0, hi = a.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (a[m] <= t + 1e-4) lo = m; else hi = m - 1;
    }
    return lo < a.length - 1 && a[lo + 1] - t < t - a[lo] ? lo + 1 : lo;
  }

  // i 番目のコマの表示区間のうち part の位置へ移動。画面に出たコマの時刻を返す（確認できなければ null）
  seekTo(i, part = 0.5) {
    const v = this.video, token = this.token;
    const to = Math.min(this.times[i] + this.offset + this.gap(i) * part, Math.max(0, v.duration - 1e-4));
    return new Promise(done => {
      let ended = false, handle = 0;
      const finish = t => {
        if (ended) return;
        ended = true;
        v.removeEventListener('seeked', onSeeked);
        if (this.canConfirm) v.cancelVideoFrameCallback(handle);
        done(token === this.token ? t : null);
      };
      // Safariは止めたままの移動で通知を出さないことがある。そのときは映像のコマを直接調べる
      const onSeeked = async () => {
        await wait(this.canConfirm && this.misses < 2 ? 250 : 16);
        for (let k = 0; k < 4 && !ended; k++) {
          const t = this.readShown();
          if (t === null) break;
          if (this.nearest(t - this.offset) === i || k === 3) { this.misses++; finish(t); return; }
          await wait(30);
        }
        if (!ended) { this.misses++; finish(null); }
      };
      if (Math.abs(v.currentTime - to) < 1e-5) { finish(null); return; }
      if (this.canConfirm) handle = v.requestVideoFrameCallback((_, m) => { this.misses = 0; finish(m.mediaTime); });
      v.addEventListener('seeked', onSeeked, { once: true });
      setTimeout(() => finish(null), 4000);
      v.currentTime = to;
    });
  }

  // いま映っているコマの時刻。移動先（コマの区間のまん中）がそのまま返る環境もあるので、
  // コマの先頭の時刻と一致するときだけ信用する
  readShown() {
    if (!('VideoFrame' in window)) return null;
    let f;
    try {
      f = new VideoFrame(this.video);
      const t = f.timestamp / 1e6, k = this.nearest(t - this.offset);
      return Math.abs(this.times[k] + this.offset - t) < this.gap(k) * .2 ? t : null;
    } catch { return null; } finally { f?.close(); }
  }

  go(i) {
    if (!this.times.length) return;
    this.pause();
    this.target = Math.max(0, Math.min(this.last, i));
    if (!this.busy) this.run();
  }

  step(n) { this.go((this.busy ? this.target : this.index) + n); }

  async run() {
    this.busy = true;
    const token = this.token;
    while (this.target !== this.index) {
      const want = this.target;
      let shown = await this.seekTo(want);
      if (token !== this.token) return;
      let got = shown === null ? want : this.nearest(shown - this.offset);
      if (got !== want && want === this.target) {
        shown = await this.seekTo(want, 0.8);      // ずれたら区間の後ろ寄りで一度だけやり直す
        if (token !== this.token) return;
        if (shown !== null) got = this.nearest(shown - this.offset);
      }
      this.index = got;
      if (want === this.target) this.target = got;
      this.onFrame(got, shown !== null);
    }
    this.busy = false;
  }

  play(rate) {
    if (!this.times.length || this.busy) return;
    const v = this.video, token = this.token;
    if (this.index >= this.last) v.currentTime = 0;
    v.playbackRate = rate;
    this.playing = true;
    v.play().catch(() => this.pause());
    const tick = (_, m) => {
      if (!this.playing || token !== this.token) return;
      const t = m ? m.mediaTime : v.currentTime;
      this.index = this.target = this.nearest(t - this.offset);
      this.onFrame(this.index, !!m);
      if (v.ended) { this.pause(); return; }
      next();
    };
    const next = () => this.canConfirm ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(() => tick());
    next();
    v.onended = () => this.pause();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.video.pause();
    // 止めた瞬間のコマに合わせ直す
    const i = this.index;
    this.index = -1;
    this.target = i;
    if (!this.busy) this.run();
    this.onPause?.();
  }
}
