// Polaroid Stack - OGraf web component (one step: play builds the stack and shows the channel pill, stop drops the photos).
//
// Polaroid-style photos fly in from the side edge and pile up in a corner as a loose, randomly rotated stack. When the last
// photo has landed, a pill with the Instagram icon and the channel name pops up. Stop removes the pill and lets the photos
// fall off the bottom of the screen one after the other (top photo first).
// play/stop resolve when their animation has finished.
const KEYS = ["images", "channel", "position", "pillVerticalPercent", "sizePercent", "flySeconds", "delaySeconds", "dropDelaySeconds"];
const STEP_COUNT = 1;
const MAX_IMAGES = 10;
const PILL_SECONDS = 0.5;       // pop-up of the pill
const PILL_HIDE_SECONDS = 0.3;  // pill disappears at the start of the stop animation

const num = (v, fallback, min, max) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const clamp01 = (k) => Math.min(1, Math.max(0, k));
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeOutQuad = (k) => 1 - (1 - k) * (1 - k);
const easeOutBack = (k, c1 = 1.2) => { const c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
// deterministic pseudo random number in 0..1 (the stack looks the same on every run)
const rand = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

// The image list can come as a real array or (depending on the controller) as JSON text or one URL per line.
function parseImages(v) {
  let list = [];
  if (Array.isArray(v)) list = v;
  else if (typeof v === "string") {
    const t = v.trim();
    if (t.startsWith("[")) { try { list = JSON.parse(t); } catch { list = []; } }
    else list = t.split(/[\r\n]+/);
  }
  return list.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean).slice(0, MAX_IMAGES);
}
function parsePosition(v) {
  const t = String(v ?? "").toLowerCase();
  return { top: t.includes("top"), left: !t.includes("right") };
}

const preload = (url) => new Promise((resolve) => {
  const probe = new Image();
  let done = false;
  const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
  probe.onload = () => { // decode now, so the first frame that shows the photo doesn't have to
    if (probe.decode) probe.decode().then(() => finish(true), () => finish(true)); else finish(true);
  };
  probe.onerror = () => finish(false);
  probe.src = url;
  setTimeout(() => finish(probe.complete && probe.naturalWidth > 0), 8000); // don't block forever
});

// ------------------------------------------------------------------------------------------------ component
const TEMPLATE = `
<style>
  :host { position: absolute; inset: 0; display: block; overflow: hidden; pointer-events: none;
          font-family: "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
  .stage { position: absolute; inset: 0; }
  .photo { position: absolute; left: 0; top: 0; background: #fff; visibility: hidden; will-change: transform;
           box-shadow: 0 0.6vw 1.4vw rgba(0,0,0,.38), 0 0.1vw 0.3vw rgba(0,0,0,.3); }
  .photo .pic { position: absolute; background: #ccc center / cover no-repeat; box-shadow: inset 0 0 0.35vw rgba(0,0,0,.35); }
  .photo .pic.missing { background: linear-gradient(135deg, #8d99ae, #2b2d42); }
  .pill { position: absolute; left: 0; top: 0; display: inline-flex; align-items: center; white-space: nowrap; visibility: hidden;
          background: #fff; color: #111; font-weight: 700; border-radius: 999px; will-change: transform;
          box-shadow: 0 0.5vw 1.2vw rgba(0,0,0,.38), 0 0.1vw 0.3vw rgba(0,0,0,.3); }
  .pill svg { flex: none; display: block; }
</style>
<div class="stage"></div>
`;

const ICON = `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
  <defs>
    <linearGradient id="ig" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0" stop-color="#feda75"/><stop offset="0.3" stop-color="#fa7e1e"/>
      <stop offset="0.6" stop-color="#d62976"/><stop offset="0.85" stop-color="#962fbf"/><stop offset="1" stop-color="#4f5bd5"/>
    </linearGradient>
  </defs>
  <rect width="48" height="48" rx="12" fill="url(#ig)"/>
  <rect x="11" y="11" width="26" height="26" rx="8" fill="none" stroke="#fff" stroke-width="3"/>
  <circle cx="24" cy="24" r="6.2" fill="none" stroke="#fff" stroke-width="3"/>
  <circle cx="31.6" cy="16.4" r="1.9" fill="#fff"/>
</svg>`;

export default class PolaroidStack extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = TEMPLATE;
    this.stage = this.shadowRoot.querySelector(".stage");
    this.data = { images: [], channel: "your_channel", position: "bottom-left", pillVerticalPercent: 88, sizePercent: 14, flySeconds: 0.8, delaySeconds: 0.3, dropDelaySeconds: 0.15 };
    this.phase = "idle";   // idle | in | hold | out
    this.step = undefined;
    this.tIn = 0;          // seconds on the fly-in timeline
    this.tOut = 0;         // seconds on the drop timeline
    this.b = null;         // the built scene (photos, pill, geometry)
    this.raf = null;
    this.lastNow = null;
    this.waiters = [];
    this.timer = null;
    this.gen = 0;
  }

  // ---------------------------------------------------------------------------------------------- scene
  async _build() {
    const gen = ++this.gen;
    const urls = parseImages(this.data.images);
    const ok = await Promise.all(urls.map(preload));
    if (gen !== this.gen) return false; // a newer build superseded this one
    const rect = this.getBoundingClientRect();
    const W = rect.width || 1920, H = rect.height || 1080;
    const pos = parsePosition(this.data.position);
    const left = pos.left;
    const pw = (W * num(this.data.sizePercent, 14, 4, 40)) / 100;   // polaroid width
    const ph = pw * 1.14, pillH = pw * 0.2, m = W * 0.035;
    const stackH = ph * 1.25, blockW = pw * 1.45, blockH = stackH + pillH * 0.55;
    const blockLeft = left ? m : W - m - blockW;
    const blockTop = pos.top ? m : H - m - blockH;
    const cx = blockLeft + blockW / 2, stackCy = blockTop + stackH / 2;
    const fly = num(this.data.flySeconds, 0.8, 0.2, 5);
    const delay = num(this.data.delaySeconds, 0.3, 0, 2);
    const sideSign = left ? -1 : 1;

    this.stage.replaceChildren();
    const photos = urls.map((url, i) => {
      const el = document.createElement("div");
      el.className = "photo";
      el.style.width = pw + "px"; el.style.height = ph + "px";
      const pic = document.createElement("div");
      pic.className = "pic" + (ok[i] ? "" : " missing");
      Object.assign(pic.style, { left: pw * 0.06 + "px", top: pw * 0.06 + "px", width: pw * 0.88 + "px", height: pw * 0.88 + "px" });
      if (ok[i]) pic.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
      el.append(pic);
      this.stage.append(el);
      const tx = cx + (rand(i, 1) - 0.5) * 2 * pw * 0.2;
      const ty = stackCy + (rand(i, 2) - 0.5) * 2 * pw * 0.12;
      const tr = (rand(i, 3) - 0.5) * 2 * 13;
      return {
        el, tx, ty, tr,
        // Created well outside the screen: even rotated by up to ~75° (half extent 0.7 pw) plus shadow the photo is not visible yet.
        x0: left ? -pw * 1.3 : W + pw * 1.3,
        y0: ty + (rand(i, 4) - 0.5) * ph * 1.2,
        r0: tr + sideSign * (30 + rand(i, 5) * 30),
        lift: ph * (0.12 + rand(i, 6) * 0.15),   // the photos are thrown in a small arc
        start: i * delay, dur: fly,
        dropDX: (rand(i, 7) - 0.5) * pw * 0.5,
        spin: (rand(i, 8) - 0.5) * 70,
      };
    });

    const pill = document.createElement("div");
    pill.className = "pill";
    Object.assign(pill.style, { height: pillH + "px", padding: `0 ${pillH * 0.4}px 0 ${pillH * 0.16}px`, gap: pillH * 0.22 + "px", fontSize: pillH * 0.46 + "px" });
    const icon = document.createElement("div");
    icon.style.cssText = `width:${pillH * 0.68}px;height:${pillH * 0.68}px;flex:none`;
    icon.innerHTML = ICON;
    const label = document.createElement("span");
    pill.append(icon, label);
    this.stage.append(pill);

    const lastLand = photos.length ? Math.max(...photos.map((p) => p.start + p.dur)) : 0;
    const pillStart = Math.max(0, lastLand - 0.15);
    // The pill sits horizontally centred on the stack; its height on screen is set independently, in % of the screen height
    // (kept fully on screen).
    const pillCy = Math.min(Math.max((H * num(this.data.pillVerticalPercent, 88, 0, 100)) / 100, pillH * 0.6), H - pillH * 0.6);
    this.b = { W, H, pw, ph, pillH, cx, pillCy, photos, pill, label, pillStart, totalIn: pillStart + PILL_SECONDS, totalOut: 0 };
    this._setChannel();
    return true;
  }

  _setChannel() {
    if (!this.b) return;
    const name = String(this.data.channel ?? "").trim().replace(/^@+/, "");
    this.b.label.textContent = name ? "@" + name : "";
  }

  // pose of a photo at fly-in time t
  _poseIn(p, t) {
    const k = clamp01((t - p.start) / p.dur);
    const e = easeOutQuad(k); // gentler start than a cubic: no big first step if a frame is late
    return {
      vis: k > 0,
      x: p.x0 + (p.tx - p.x0) * e,
      y: p.y0 + (p.ty - p.y0) * e - Math.sin(Math.PI * k) * p.lift,
      r: p.r0 + (p.tr - p.r0) * easeOutBack(k),
    };
  }

  _place(p, x, y, r, vis) {
    const { pw, ph } = this.b;
    p.el.style.visibility = vis ? "visible" : "hidden";
    p.el.style.transform = `translate(${(x - pw / 2).toFixed(1)}px, ${(y - ph / 2).toFixed(1)}px) rotate(${r.toFixed(2)}deg)`;
  }

  // pill: s = scale/progress (may overshoot 1), a = opacity
  _placePill(s) {
    const { pill, cx, pillCy, pillH } = this.b;
    const vis = s > 0.01;
    pill.style.visibility = vis ? "visible" : "hidden";
    pill.style.opacity = String(clamp01(s * 1.6));
    const rise = (1 - clamp01(s)) * pillH * 0.5;
    pill.style.transform = `translate(${cx.toFixed(1)}px, ${(pillCy + rise).toFixed(1)}px) translate(-50%, -50%) scale(${Math.max(0.01, s).toFixed(3)})`;
  }

  _render() {
    const b = this.b;
    if (!b) return;
    if (this.phase === "out") {
      for (const p of b.photos) {
        const f = p.freeze;
        if (!f.vis) { this._place(p, 0, 0, 0, false); continue; }
        const k = clamp01((this.tOut - p.dropStart) / p.dropDur);
        this._place(p, f.x + p.dropDX * k, f.y + p.dropD * k * k, f.r + p.spin * k * k, true); // free fall: distance grows with t²
      }
      this._placePill(b.pillFreeze * (1 - easeOutCubic(clamp01(this.tOut / PILL_HIDE_SECONDS))));
    } else {
      for (const p of b.photos) { const q = this._poseIn(p, this.tIn); this._place(p, q.x, q.y, q.r, q.vis); }
      this._placePill(easeOutBack(clamp01((this.tIn - b.pillStart) / PILL_SECONDS), 1.6));
    }
  }

  // Stop: remember where every photo is right now (also if the fly-in is still running) and let it fall from there.
  _startOut() {
    const b = this.b;
    const g = 2.6 * b.H; // gravity in px/s²
    b.pillFreeze = easeOutBack(clamp01((this.tIn - b.pillStart) / PILL_SECONDS), 1.6);
    const floorY = b.H + b.ph * 0.8;
    const n = b.photos.length;
    let total = PILL_HIDE_SECONDS;
    const drop = num(this.data.dropDelaySeconds, 0.15, 0, 2);
    b.photos.forEach((p, i) => {
      p.freeze = this._poseIn(p, this.tIn);
      p.dropD = Math.max(0, floorY - p.freeze.y);
      p.dropDur = Math.max(0.2, Math.sqrt((2 * p.dropD) / g));
      p.dropStart = 0.1 + (n - 1 - i) * drop; // the photo on top falls first
      if (p.freeze.vis) total = Math.max(total, p.dropStart + p.dropDur);
    });
    b.totalOut = total;
    this.tOut = 0;
    this.phase = "out";
  }

  // ---------------------------------------------------------------------------------------------- loop
  _loop = (now) => {
    // The first frame only sets the time base. A late frame (decoding, GC) must not make the photos jump: time may run slower, never skip.
    const dt = this.lastNow === null ? 0 : Math.min(0.04, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    if (this.phase === "in") {
      this.tIn += dt;
      if (this.tIn >= this.b.totalIn) { this.tIn = this.b.totalIn; this.phase = "hold"; }
    } else if (this.phase === "out") {
      this.tOut += dt;
      if (this.tOut >= this.b.totalOut) this._finishOut();
    }
    if (this.phase === "idle") return this._settle();
    this._render();
    if (this.phase === "hold") return this._settle();
    this.raf = requestAnimationFrame(this._loop);
  };

  _finishOut() {
    this.phase = "idle";
    this.stage.replaceChildren();
    this.b = null;
  }

  _settle() {
    clearTimeout(this.timer);
    const w = this.waiters;
    this.waiters = [];
    for (const resolve of w) resolve();
  }

  // Resolves when the running animation has finished (or is superseded).
  _wait(seconds) {
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this._settle(), (seconds + 1.5) * 1000); // a hidden tab doesn't run animation frames
    });
  }

  _run() {
    cancelAnimationFrame(this.raf);
    this.lastNow = null;
    this.raf = requestAnimationFrame(this._loop);
  }

  async _in(skip) {
    if (this.phase === "in" || this.phase === "hold") return this._wait(this.phase === "in" ? this.b.totalIn - this.tIn : 0).then(() => {});
    cancelAnimationFrame(this.raf);
    this._settle();
    this.phase = "idle";
    const built = await this._build(); // also loads the photos, so they don't pop in during the animation
    if (!built) return;
    if (!skip) await this._warmUp();
    if (this.phase !== "idle" || !this.b) return; // superseded while warming up
    this.tIn = skip ? this.b.totalIn : 0;
    this.phase = skip ? "hold" : "in";
    this._render();
    if (skip) return;
    const wait = this._wait(this.b.totalIn);
    this._run();
    return wait;
  }

  // Paint every photo once at its final spot (practically invisible) so the browser has rasterised and uploaded them
  // before the fly-in starts; otherwise the first visible frames are slow and the photos seem to jump into view.
  async _warmUp() {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    for (const p of this.b.photos) { this._place(p, p.tx, p.ty, p.tr, true); p.el.style.opacity = "0.01"; }
    await frame(); await frame();
    for (const p of this.b.photos) { p.el.style.opacity = ""; this._place(p, 0, 0, 0, false); }
  }

  async _out(skip) {
    if (this.phase === "idle") return;
    if (this.phase === "out") return this._wait(this.b.totalOut - this.tOut);
    cancelAnimationFrame(this.raf);
    this._settle();
    this._startOut();
    if (skip) { this._finishOut(); return; }
    this._render();
    const wait = this._wait(this.b.totalOut);
    this._run();
    return wait;
  }

  // ---------------------------------------------------------------------------------------------- OGraf API
  _merge(data) {
    if (data && typeof data === "object") for (const k of KEYS) if (k in data) this.data[k] = data[k];
  }

  async load(params) {
    this._merge(params?.data);
    await Promise.all(parseImages(this.data.images).map(preload)); // warm the cache so play starts without delay
    return { statusCode: 200 };
  }

  async dispose() {
    this.gen++;
    cancelAnimationFrame(this.raf);
    this._settle();
    this.shadowRoot.innerHTML = "";
    return { statusCode: 200 };
  }

  // The channel name changes immediately; images, position, pill height, size and timings apply the next time it is played.
  async updateAction(params) {
    this._merge(params?.data);
    this._setChannel();
    return { statusCode: 200 };
  }

  // Step model (stepCount 1): play -> step 0 (stack and pill visible). Playing again moves past the last step,
  // which is the end of the graphic, so the photos drop. The target step follows the OGraf spec.
  async playAction(params) {
    const goto = Number.isInteger(params?.goto) && params.goto >= 0 ? params.goto : undefined;
    const delta = Number.isFinite(params?.delta) ? params.delta : 1;
    const target = goto !== undefined ? goto : (this.step === undefined ? -1 : this.step) + delta;
    const leaving = target >= STEP_COUNT || target < 0;
    this.step = leaving ? undefined : target;
    const step = this.step; // a newer call may change this.step while we wait
    if (leaving) await this._out(params?.skipAnimation); else await this._in(params?.skipAnimation);
    return { statusCode: 200, currentStep: step };
  }

  async stopAction(params) {
    this.step = undefined;
    await this._out(params?.skipAnimation); // resolves when the last photo has left: the renderer may remove the graphic right after
    return { statusCode: 200 };
  }

  async customAction(params) {
    return { statusCode: 404, statusMessage: `Unknown action: ${params?.id}` };
  }
}
