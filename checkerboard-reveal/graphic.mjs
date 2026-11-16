// Checkerboard Image Reveal - OGraf web component (one step: play reveals the image and keeps it, stop takes it away again).
//
// A wave of rounded tiles pops in from the screen centre, spinning and bouncing into place. Every tile shows the part of
// the full-screen image that lies under it. Once all tiles have landed their corners square off, so the complete image
// is visible. Stop plays the same sequence backwards. play/stop resolve when their animation has finished.
const KEYS = ["image", "imageFit", "backgroundColor", "tileColumns", "waveSeconds", "tileSeconds"];
const STEP_COUNT = 1;

const num = (v, fallback, min, max) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const clamp01 = (k) => Math.min(1, Math.max(0, k));
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeInOutCubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOutBack = (k) => { const c1 = 2.2, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
// deterministic pseudo random number in 0..1 (the same tiles wobble the same way on every run)
const rand = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

const TILE_RADIUS = 0.06;   // corner radius relative to tile size while the tiles are still separate
const TILE_OVERLAP = 1.06;  // tiles overlap slightly so no gaps show between rounded corners
const JITTER = 0.08;        // random start offset per tile in seconds
const SETTLE = 0.35;        // seconds after the last tile has landed in which the corners square off

const color = (v, fallback) => {
  const t = String(v ?? "").trim();
  return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t) || t.toLowerCase() === "transparent" ? t : fallback;
};
const parseFit = (v) => {
  const t = String(v ?? "").trim().toLowerCase();
  return ["stretch", "center", "fit", "zoom"].find((x) => t.includes(x)) || "zoom";
};

// ------------------------------------------------------------------------------------------------ tiles
function buildTiles(W, H, cols) {
  const cell = W / cols;
  const rows = Math.max(1, Math.ceil(H / cell - 1e-6));
  const oy = (H - rows * cell) / 2;
  const maxD = Math.hypot(W / 2, H / 2);
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const cx = (c + 0.5) * cell, cy = oy + (r + 0.5) * cell;
      tiles.push({
        cx, cy,
        d: Math.min(1, Math.hypot(cx - W / 2, cy - H / 2) / maxD), // 0 = centre, 1 = corner
        jitter: rand(i, 1) * JITTER,
        rot0: (rand(i, 3) < 0.5 ? -1 : 1) * (35 + rand(i, 4) * 55),
      });
    }
  }
  return { tiles, size: cell * TILE_OVERLAP };
}

// State of one tile at timeline position s (seconds).
function tileAt(tl, s, wave, dur) {
  const k = clamp01((s - (tl.d * wave + tl.jitter)) / dur);
  return { scale: k <= 0 ? 0 : easeOutBack(k), rot: tl.rot0 * (1 - easeOutCubic(k)) };
}

// ------------------------------------------------------------------------------------------------ component
const SVGNS = "http://www.w3.org/2000/svg";
const TEMPLATE = `
<style>
  :host { position: absolute; inset: 0; display: block; overflow: hidden; pointer-events: none; }
  svg.stage { position: absolute; inset: 0; width: 100%; height: 100%; display: none; }
  :host(.on) svg.stage { display: block; }
</style>
<svg class="stage" xmlns="${SVGNS}" preserveAspectRatio="none">
  <defs>
    <clipPath id="tile" clipPathUnits="userSpaceOnUse"><rect class="tile-clip"/></clipPath>
    <linearGradient id="ph" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2b2d42"/><stop offset="1" stop-color="#8d99ae"/>
    </linearGradient>
    <g id="content">
      <rect class="bg" width="100%" height="100%" fill="#000"/>
      <rect class="placeholder" width="100%" height="100%" fill="url(#ph)"/>
      <image class="img" x="0" y="0" width="100%" height="100%" preserveAspectRatio="xMidYMid slice"/>
    </g>
  </defs>
  <g class="tiles"></g>
</svg>
`;

export default class CheckerboardImageReveal extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = TEMPLATE;
    this.stage = this.shadowRoot.querySelector("svg.stage");
    this.tilesG = this.shadowRoot.querySelector(".tiles");
    this.clipRect = this.shadowRoot.querySelector(".tile-clip");
    this.bg = this.shadowRoot.querySelector(".bg");
    this.imgEl = this.shadowRoot.querySelector(".img");
    this.placeholder = this.shadowRoot.querySelector(".placeholder");
    this.data = { image: "", imageFit: "zoom", backgroundColor: "#00000000", tileColumns: 8, waveSeconds: 0.6, tileSeconds: 0.5 };
    this.s = 0;          // position on the timeline in seconds: 0 = nothing visible, total = full image
    this.motion = 0;     // +1 playing in, -1 playing out, 0 idle
    this.step = undefined;
    this.raf = null;
    this.lastNow = null;
    this.p = null;
    this.groups = [];
    this.imageUrl = null;
    this.natW = 0; this.natH = 0;
    this.waiters = [];
    this.timer = null;
  }

  // Everything that depends on the fields and the screen size; recalculated whenever a play starts from nothing.
  _setup() {
    const rect = this.getBoundingClientRect();
    const W = rect.width || 1920, H = rect.height || 1080;
    const cols = Math.round(num(this.data.tileColumns, 8, 3, 20));
    const wave = num(this.data.waveSeconds, 0.6, 0, 10);
    const dur = num(this.data.tileSeconds, 0.5, 0.1, 5);
    const { tiles, size } = buildTiles(W, H, cols);
    const total = wave + JITTER + dur + SETTLE;
    this.p = { W, H, tiles, size, wave, dur, total };
    this.stage.setAttribute("viewBox", `0 0 ${W} ${H}`);
    for (const a of ["x", "y"]) this.clipRect.setAttribute(a, String(-size / 2));
    this.clipRect.setAttribute("width", String(size)); this.clipRect.setAttribute("height", String(size));
    this.tilesG.replaceChildren();
    // every tile: outer group = position / spin / scale, inner group = rounded clip, <use> = the shared full-screen image shifted so this tile's part is in the middle
    this.groups = tiles.map((tl) => {
      const g = document.createElementNS(SVGNS, "g");
      const clipped = document.createElementNS(SVGNS, "g");
      clipped.setAttribute("clip-path", "url(#tile)");
      const use = document.createElementNS(SVGNS, "use");
      use.setAttribute("href", "#content");
      use.setAttribute("x", String(-tl.cx));
      use.setAttribute("y", String(-tl.cy));
      clipped.append(use); g.append(clipped);
      this.tilesG.append(g);
      return g;
    });
    this._applyImageLayout();
  }

  // How the image is placed on the screen and the colour behind it (visible when the image doesn't cover everything).
  _applyImageLayout() {
    const rect = this.getBoundingClientRect();
    const W = this.p?.W ?? (rect.width || 1920), H = this.p?.H ?? (rect.height || 1080);
    const fit = parseFit(this.data.imageFit);
    const img = this.imgEl;
    let x = 0, y = 0, w = W, h = H, par = "xMidYMid slice";
    if (fit === "fit") par = "xMidYMid meet";
    else if (fit === "stretch") par = "none";
    else if (fit === "center" && this.natW > 0 && this.natH > 0) { // original size, no scaling
      w = this.natW; h = this.natH; x = (W - w) / 2; y = (H - h) / 2; par = "none";
    } else if (fit === "center") par = "xMidYMid meet"; // size unknown (e.g. an SVG without dimensions)
    img.setAttribute("x", String(x)); img.setAttribute("y", String(y));
    img.setAttribute("width", String(w)); img.setAttribute("height", String(h));
    img.setAttribute("preserveAspectRatio", par);
    // the shared content is only as large as the screen
    this.bg.setAttribute("width", String(W)); this.bg.setAttribute("height", String(H));
    this.placeholder.setAttribute("width", String(W)); this.placeholder.setAttribute("height", String(H));
    this.bg.setAttribute("fill", color(this.data.backgroundColor, "#00000000"));
  }

  _render() {
    if (!this.p) return;
    const { tiles, size, wave, dur, total } = this.p;
    const on = this.s > 0;
    this.classList.toggle("on", on);
    if (!on) return;
    // corners square off at the very end so that the finished picture has no gaps
    const settle = easeInOutCubic(clamp01((this.s - (total - SETTLE)) / SETTLE));
    const rx = size * TILE_RADIUS * (1 - settle);
    this.clipRect.setAttribute("rx", rx.toFixed(2));
    tiles.forEach((tl, i) => {
      const f = tileAt(tl, this.s, wave, dur), g = this.groups[i];
      if (f.scale <= 0.001) { g.style.display = "none"; return; }
      g.style.display = "";
      g.setAttribute("transform", `translate(${tl.cx.toFixed(2)} ${tl.cy.toFixed(2)}) rotate(${(f.rot * (1 - settle)).toFixed(2)}) scale(${f.scale.toFixed(4)})`);
    });
  }

  _loop = (now) => {
    // The first frame only establishes the time base.
    const dt = this.lastNow === null ? 0 : Math.min(0.25, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.s += this.motion * dt;
    // Only the end in the direction of travel counts, otherwise a 0 ms first frame would look like "arrived at the start".
    if (this.motion > 0 && this.s >= this.p.total) { this.s = this.p.total; this.motion = 0; }
    else if (this.motion < 0 && this.s <= 0) { this.s = 0; this.motion = 0; }
    this._render();
    if (this.motion !== 0) this.raf = requestAnimationFrame(this._loop);
    else this._settle();
  };

  // Resolves everybody waiting for the animation to finish (or to be superseded by a newer one).
  _settle() {
    clearTimeout(this.timer);
    const w = this.waiters;
    this.waiters = [];
    for (const resolve of w) resolve();
  }

  _go(direction, skip) {
    if (direction > 0 && this.s <= 0) this._setup(); // fresh start: pick up the current field values and screen size
    if (!this.p) this._setup();
    cancelAnimationFrame(this.raf);
    this._settle(); // an earlier play/stop that is still running is superseded
    if (skip) {
      this.s = direction > 0 ? this.p.total : 0;
      this.motion = 0;
      this._render();
      return Promise.resolve();
    }
    this.motion = direction;
    this.lastNow = null;
    this._render();
    const remaining = direction > 0 ? this.p.total - this.s : this.s;
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      // safety net: a hidden tab doesn't run animation frames, never leave the caller waiting forever
      this.timer = setTimeout(() => this._settle(), (remaining + 1.5) * 1000);
      this.raf = requestAnimationFrame(this._loop);
    });
  }

  _applyImage() {
    const url = String(this.data.image ?? "").trim();
    if (url === this.imageUrl) return Promise.resolve();
    this.imageUrl = url;
    if (!url) {
      this.natW = this.natH = 0;
      this.imgEl.removeAttribute("href");
      this.placeholder.style.display = "";
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const probe = new Image();
      const done = (ok) => {
        if (this.imageUrl !== url) return resolve();      // a newer image was requested meanwhile
        this.placeholder.style.display = ok ? "none" : ""; // show the placeholder if the image can't be loaded
        if (ok) this.imgEl.setAttribute("href", url); else this.imgEl.removeAttribute("href");
        this._applyImageLayout();
        resolve();
      };
      probe.onload = () => { this.natW = probe.naturalWidth; this.natH = probe.naturalHeight; done(true); };
      probe.onerror = () => done(false);
      probe.src = url;
      setTimeout(() => done(probe.complete && probe.naturalWidth > 0), 8000); // don't block load() forever
    });
  }

  _merge(data) {
    if (data && typeof data === "object") for (const k of KEYS) if (k in data) this.data[k] = data[k];
  }

  async load(params) {
    this._merge(params?.data);
    await this._applyImage(); // wait for the image so it doesn't pop in during the animation
    return { statusCode: 200 };
  }

  async dispose() {
    cancelAnimationFrame(this.raf);
    this._settle();
    this.shadowRoot.innerHTML = "";
    return { statusCode: 200 };
  }

  // Image, placement and background colour change immediately; tile columns and timings apply the next time it is played.
  async updateAction(params) {
    this._merge(params?.data);
    await this._applyImage();
    this._applyImageLayout();
    return { statusCode: 200 };
  }

  // Step model (stepCount 1): play -> step 0 (image fully visible). Playing again moves past the last step,
  // which is the end of the graphic, so the image animates out.
  async playAction(params) {
    const goto = Number.isInteger(params?.goto) && params.goto >= 0 ? params.goto : undefined;
    const delta = Number.isFinite(params?.delta) ? params.delta : 1;
    const target = goto !== undefined ? goto : (this.step === undefined ? -1 : this.step) + delta;
    this.step = target >= STEP_COUNT || target < 0 ? undefined : target;
    const step = this.step; // a newer call may change this.step while we wait
    await this._go(step === undefined ? -1 : +1, params?.skipAnimation);
    return { statusCode: 200, currentStep: step };
  }

  async stopAction(params) {
    this.step = undefined;
    await this._go(-1, params?.skipAnimation);
    return { statusCode: 200 };
  }

  async customAction(params) {
    return { statusCode: 404, statusMessage: `Unknown action: ${params?.id}` };
  }
}
