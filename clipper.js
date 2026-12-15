/* Long-video clipper for the Social Hub.
   Runs entirely on the person's phone or computer, so videos of any size work:
   1. analyse(): looks through the video and scores every moment for sharpness and movement
      (skipping dark, blurry, shaky or still bits);
   2. choose(): picks the best 10-second moments (more for longer videos, max 8), with a small
      bonus for the end of the video, where the finished groom is usually shown off;
   3. record(): plays each chosen moment and records it as a 720p clip with sound.
   Exposes window.__clipper. */
(function(){
  const CLIP = 10;              // seconds per clip
  const OUT_LONG = 1280;        // long side of the clips (720p)
  const BITRATE = 1800000;      // ~2.4 MB per 10-second clip (Google Drive copies need under ~3 MB)
  const MAX_CLIPS = 8;

  function pickMime(){
    if (!window.MediaRecorder) return '';
    const list = ['video/mp4;codecs="avc1.42E01F,mp4a.40.2"', 'video/mp4;codecs=avc1', 'video/mp4',
      'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (const m of list){ try{ if (MediaRecorder.isTypeSupported(m)) return m; }catch(e){} }
    return '';
  }
  function supported(){
    return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickMime());
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function once(el, ev, ms){
    return new Promise((res, rej) => {
      let t;
      const ok = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); res(); };
      const bad = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); rej(new Error("The video couldn't be read on this device.")); };
      el.addEventListener(ev, ok); el.addEventListener('error', bad);
      if (ms) t = setTimeout(() => { el.removeEventListener(ev, ok); el.removeEventListener('error', bad); rej(new Error('The video took too long to respond.')); }, ms);
    });
  }
  /* A video element kept in the page (some phones won't decode frames for videos that aren't). */
  function makeVideo(url, muted){
    const v = document.createElement('video');
    v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.muted = !!muted;
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
    v.src = url; document.body.appendChild(v);
    return v;
  }
  async function ready(v){
    if (v.readyState < 1) await once(v, 'loadedmetadata', 60000);
    if (v.readyState < 2) await once(v, 'loadeddata', 60000).catch(() => {});
  }
  async function seek(v, t){
    if (Math.abs(v.currentTime - t) < 0.02 && v.readyState >= 2) return;
    const p = once(v, 'seeked', 20000); v.currentTime = t; await p;
  }
  function stop(signal){ if (signal && signal.aborted) throw Object.assign(new Error('Stopped.'), { stopped: true }); }

  /* ---------- 1. analyse ---------- */
  async function analyse(file, onProgress, signal){
    const url = URL.createObjectURL(file);
    const v = makeVideo(url, true);
    try{
      await ready(v);
      const D = v.duration;
      if (!isFinite(D) || D <= 0) throw new Error("Couldn't work out how long the video is.");
      const vw = v.videoWidth || 16, vh = v.videoHeight || 9;
      const W = 64, H = Math.max(16, Math.round(W * vh / vw));
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d', { willReadFrequently: true });
      const n = Math.min(360, Math.max(12, Math.round(D * 2)));
      const step = D / n;
      const samples = []; let prev = null;
      for (let i = 0; i < n; i++){
        stop(signal);
        const t = Math.min(D - 0.05, (i + 0.5) * step);
        await seek(v, t);
        g.drawImage(v, 0, 0, W, H);
        const px = g.getImageData(0, 0, W, H).data;
        const Y = new Float32Array(W * H); let sum = 0;
        for (let j = 0, k = 0; j < px.length; j += 4, k++){ const y = 0.299*px[j] + 0.587*px[j+1] + 0.114*px[j+2]; Y[k] = y; sum += y; }
        let sharp = 0, cnt = 0;
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++){
          const k = y * W + x; sharp += Math.abs(4*Y[k] - Y[k-1] - Y[k+1] - Y[k-W] - Y[k+W]); cnt++; }
        let motion = 0;
        if (prev){ for (let k = 0; k < Y.length; k++) motion += Math.abs(Y[k] - prev[k]); motion /= Y.length; }
        samples.push({ t, luma: sum / Y.length, sharp: cnt ? sharp / cnt : 0, motion });
        prev = Y;
        if (onProgress) onProgress((i + 1) / n);
      }
      if (samples.length > 1) samples[0].motion = samples[1].motion;
      return { duration: D, step, samples, width: vw, height: vh };
    } finally { v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url); }
  }

  /* ---------- 2. choose the best moments ---------- */
  function robust(arr){
    const s = [...arr].sort((a, b) => a - b); const q = p => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
    const med = q(0.5), iqr = (q(0.75) - q(0.25)) || 1;
    return x => (x - med) / iqr;
  }
  function howMany(D){ return Math.min(MAX_CLIPS, Math.max(1, Math.round(D / 40))); }
  function choose(a, count){
    const D = a.duration, S = a.samples;
    if (D <= CLIP + 2) return [{ start: 0, end: Math.min(D, CLIP), score: 0 }];
    const zs = robust(S.map(s => s.sharp)), zm = robust(S.map(s => s.motion));
    const sc = S.map(s => {
      let m = zm(s.motion); if (m > 2.5) m = 2.5 - (m - 2.5);        // a bit of movement is good, very shaky is not
      let v = zs(s.sharp) + 0.7 * m;
      if (s.luma < 35) v -= 2; else if (s.luma > 235) v -= 1;      // too dark / blown out
      if (s.motion < 0.6) v -= 0.5;                                 // frozen or nothing happening
      return v;
    });
    const wins = [];
    for (let start = 0; start + CLIP <= D + 0.001; start += Math.max(0.5, a.step)){
      const end = Math.min(D, start + CLIP);
      let tot = 0, n = 0, dark = 0;
      S.forEach((s, i) => { if (s.t >= start && s.t < end){ tot += sc[i]; n++; if (s.luma < 35) dark++; } });
      if (!n) continue;
      let score = tot / n;
      if (dark / n > 0.5) score -= 3;
      if (end >= D * 0.85) score += 0.4;                             // the finished look is usually at the end
      wins.push({ start, end, score });
    }
    const lastStart = Math.max(0, D - CLIP);
    if (!wins.some(w => Math.abs(w.start - lastStart) < 0.01)){
      let tot = 0, n = 0; S.forEach((s, i) => { if (s.t >= lastStart){ tot += sc[i]; n++; } });
      wins.push({ start: lastStart, end: D, score: (n ? tot / n : 0) + 0.4 });
    }
    wins.sort((x, y) => y.score - x.score);
    const want = count || howMany(D), picked = [];
    for (const w of wins){
      if (picked.length >= want) break;
      if (picked.some(p => w.start < p.end + 1 && p.start < w.end + 1)) continue;
      picked.push(w);
    }
    return picked.sort((x, y) => x.start - y.start).map(w => ({ start: +w.start.toFixed(2), end: +w.end.toFixed(2), score: +w.score.toFixed(2) }));
  }

  /* ---------- 3. record ---------- */
  /* Call prepare() straight from the tap on "Clip it": phones only allow sound to play
     (and so be recorded) from a video and audio set up during a tap. */
  /* For several videos, make one audioContext() during the tap and pass it to every prepare(). */
  function audioContext(){
    try{ const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; const c = new AC(); c.resume().catch(() => {}); return c; }catch(e){ return null; }
  }
  function prepare(file, sharedCtx){
    const url = URL.createObjectURL(file);
    const v = makeVideo(url, false);
    v.preload = 'metadata';
    let ctx = sharedCtx || null, dest = null;
    try{
      if (!ctx) ctx = audioContext();
      if (ctx){ const src = ctx.createMediaElementSource(v); dest = ctx.createMediaStreamDestination(); src.connect(dest); }
    }catch(e){ dest = null; }
    const unlocked = v.play().then(() => { v.pause(); return true; }).catch(() => false);
    return { url, v, ctx, dest, unlocked, sound: !!dest, ownCtx: !sharedCtx };
  }
  function release(p){
    if (!p) return;
    try{ p.v.pause(); p.v.removeAttribute('src'); p.v.load(); p.v.remove(); }catch(e){}
    try{ URL.revokeObjectURL(p.url); }catch(e){}
    try{ p.ownCtx && p.ctx && p.ctx.close(); }catch(e){}
  }
  async function record(p, seg, onProgress, signal){
    const v = p.v;
    if (v.preload !== 'auto'){ v.preload = 'auto'; if (v.readyState < 2) v.load(); }
    await ready(v);
    if (!(await p.unlocked)){ v.muted = true; p.sound = false; }   // this device wouldn't let it play with sound
    if (p.ctx && p.ctx.state === 'suspended') await p.ctx.resume().catch(() => {});
    const vw = v.videoWidth || 1280, vh = v.videoHeight || 720;
    const s = Math.min(1, OUT_LONG / Math.max(vw, vh));
    const cw = Math.round(vw * s / 2) * 2, ch = Math.round(vh * s / 2) * 2;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    const mime = pickMime();
    const tracks = [...c.captureStream(30).getVideoTracks()];
    if (p.dest && p.sound) tracks.push(...p.dest.stream.getAudioTracks());
    const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: BITRATE, audioBitsPerSecond: 96000 });
    const chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(r => rec.onstop = r);
    await seek(v, seg.start);
    g.drawImage(v, 0, 0, cw, ch);
    let thumb = null; const len = Math.max(0.5, seg.end - seg.start);
    const grabThumb = () => { const t = document.createElement('canvas'); const k = Math.min(1, 420 / Math.max(cw, ch));
      t.width = Math.round(cw * k); t.height = Math.round(ch * k); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      thumb = t.toDataURL('image/jpeg', 0.75); };
    let done = false, paused = false;
    const onVis = () => {                          // phone locked or app switched: pause and carry on afterwards
      if (done) return;
      if (document.hidden){ if (!paused){ paused = true; v.pause(); try{ rec.pause(); }catch(e){} } }
      else if (paused){ paused = false; try{ rec.resume(); }catch(e){} v.play().catch(() => {}); }
    };
    document.addEventListener('visibilitychange', onVis);
    try{
      rec.start(1000);
      await v.play();
      await new Promise((resolve, reject) => {
        const tick = () => {
          if (done) return;
          if (signal && signal.aborted){ done = true; return reject(Object.assign(new Error('Stopped.'), { stopped: true })); }
          g.drawImage(v, 0, 0, cw, ch);
          const into = v.currentTime - seg.start;
          if (!thumb && into >= len * 0.4) grabThumb();
          if (onProgress) onProgress(Math.min(1, Math.max(0, into / len)));
          if (v.currentTime >= seg.end - 0.02 || v.ended){ done = true; return resolve(); }
          if (v.requestVideoFrameCallback && !paused) v.requestVideoFrameCallback(tick); else setTimeout(tick, 30);
        };
        tick();
        /* safety net in case frames stop arriving */
        const guard = setInterval(() => { if (done){ clearInterval(guard); return; } if (!paused && (v.currentTime >= seg.end - 0.02 || v.ended)){ done = true; clearInterval(guard); resolve(); } }, 250);
      });
    } finally {
      done = true;
      document.removeEventListener('visibilitychange', onVis);
      v.pause();
      if (rec.state !== 'inactive') rec.stop();
      await stopped;
      tracks.forEach(t => { if (t.kind === 'video') t.stop(); });
    }
    if (!thumb) grabThumb();
    const type = mime.split(';')[0] || 'video/webm';
    const blob = new Blob(chunks, { type });
    if (!blob.size) throw new Error("The clip came out empty on this device.");
    return { blob, type, ext: /mp4/.test(type) ? 'mp4' : 'webm', thumb, width: cw, height: ch, sound: p.sound };
  }

  /* Folder name from the file name: a name if it starts with one, otherwise the whole file name ("Heidi in the bath" → "Heidi"). */
  const GENERIC = /^(a|an|the|my|our|apricot|white|black|brown|red|grey|gray|cream|golden|chocolate|dog|dogs|pup|puppy|puppies|cockapoo|cavapoo|labradoodle|sheepadoodle|doodle|schnauzer|poodle|spaniel|groom|grooming|video|clip|img|pxl|vid|mov|before|after|full|long|new)$/i;
  function guessFolder(name){
    const base = String(name || '').replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/[_]+/g, ' ').trim();
    const first = (base.split(/\s+/)[0] || '').replace(/[^\p{L}'-]/gu, '');
    if (first && first.length > 1 && !GENERIC.test(first) && !/\d/.test(base.split(/\s+/)[0])) return first[0].toUpperCase() + first.slice(1);
    return base.slice(0, 40) || 'Clips';
  }
  function baseName(name){ return String(name || 'Video').replace(/\.[A-Za-z0-9]{2,5}$/, '').trim() || 'Video'; }

  window.__clipper = { supported, pickMime, analyse, choose, howMany, audioContext, prepare, record, release, guessFolder, baseName, CLIP, sleep };
})();
