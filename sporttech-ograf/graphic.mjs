/**
 * sporttech.io live result — lower third (EBU OGraf v1 Graphic)
 *
 * Connects to a sporttech.io event and shows the most recently published
 * routine: rank, athlete(s), club/nation, D / E / T / H / penalty and total.
 * With "autoShow" it animates in by itself on every new result and out again
 * after "holdSeconds". playAction/stopAction always work manually too.
 *
 * Laid out for 1920×1080 and scaled with container units, so it works at any
 * output size.
 */

import { LiveResults, buildResult, buildStageTable, listStages, scoreLabels } from "./lib/sporttech-data.mjs";
import { TableLayer, TABLE_CSS } from "./lib/tables.mjs";

const DEFAULTS = {
  eventId: "",
  ovsUrl: "",
  stageIds: "",
  competitionIds: "",
  autoShow: true,
  holdSeconds: 8,
  showBreakdown: true,
  showSubline: true,
  foregroundColor: "#ffffff",
  backgroundColor: "#0c121af0",
  accentColor: "#00a3e0",
  transport: "sse",
  pollSeconds: 3,
  labelTotal: "Total",
  labelRoutine: "Routine",
  labelStageTotal: "Stage total",
  labelPenalty: "Pen",
  labelRoutineShort: "R",
  labelNoResults: "No results yet",
  labelCorrection: "Correction",
  compactMargin: 120,
  competitionNames: [],
};

const DUR = { play: 900, update: 600, stop: 500 };

const CSS = /* css */ `
:host {
  position: absolute; inset: 0; display: block; overflow: hidden;
  container-type: size;
  --u: calc(100cqw / 1920);
  /* set at runtime from foreground / background / accent, see deriveColors() */
  --accent: #00a3e0;
  --accent-ink: #ffffff;
  --panel: #0c121af0;
  --panel-2: #0c121acc;
  --ink: #ffffff;
  --ink-dim: #ffffffad;
  --penalty: #ff8a80;
  --divider: #ffffff1f;
  --shadow: #00000059;
  --hl: #00a3e0;
  --hl-ink: #ffffff;
  --rank-num: #00a3e0;
  --thead: #ffffff0d;
  --stripe: #ffffff09;
  --compact-rank: #ffffff0f;
  --live: #e4002b;
  --live-ink: #ffffff;
  font-family: "Inter", "Roboto", "Helvetica Neue", Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}
* { box-sizing: border-box; margin: 0; padding: 0; }

.l3 {
  position: absolute;
  left: calc(var(--u) * 120);
  bottom: calc(var(--u) * 96);
  display: grid;
  grid-template-columns: auto auto;
  grid-template-rows: auto auto;
  visibility: hidden;
}
.l3.on { visibility: visible; }

/* rank */
.rank {
  grid-row: 1; grid-column: 1;
  width: calc(var(--u) * 96); height: calc(var(--u) * 96);
  background: var(--accent); color: var(--accent-ink);
  display: grid; place-items: center;
  font-size: calc(var(--u) * 54); font-weight: 800; letter-spacing: -0.02em;
  transform-origin: 50% 100%;
  position: relative; z-index: 2;
}
.rank.none { font-size: calc(var(--u) * 30); }

/* main bar */
.bar {
  grid-row: 1; grid-column: 2;
  justify-self: start;
  height: calc(var(--u) * 96);
  background: var(--panel); color: var(--ink);
  display: flex; align-items: stretch;
  overflow: hidden;
  position: relative; z-index: 2;
  box-shadow: 0 calc(var(--u) * 8) calc(var(--u) * 24) var(--shadow);
}
.who {
  display: flex; flex-direction: column; justify-content: center;
  padding: 0 calc(var(--u) * 34) 0 calc(var(--u) * 30);
  white-space: nowrap; min-width: calc(var(--u) * 360);
}
.name { font-size: calc(var(--u) * 40); line-height: 1.05; font-weight: 400; }
.name b { font-weight: 800; text-transform: uppercase; letter-spacing: 0.01em; }
.name.long { font-size: calc(var(--u) * 32); }
.repr {
  margin-top: calc(var(--u) * 5);
  font-size: calc(var(--u) * 22); color: var(--ink-dim); font-weight: 500;
  letter-spacing: 0.02em;
}

.scores { display: flex; align-items: stretch; }
.cell {
  width: calc(var(--u) * 122);
  display: flex; flex-direction: column; justify-content: center; align-items: center;
  border-left: calc(var(--u) * 1.5) solid var(--divider);
}
.cell .k {
  font-size: calc(var(--u) * 16); font-weight: 700; color: var(--ink-dim);
  letter-spacing: 0.14em; text-transform: uppercase;
}
.cell .v { font-size: calc(var(--u) * 31); font-weight: 600; margin-top: calc(var(--u) * 2); display: inline-block; transform-origin: 50% 55%; }

/* "Correction" box under the total cell: inverted colours */
.corr {
  position: absolute; z-index: 1;
  height: calc(var(--u) * 40);
  display: none; align-items: center; justify-content: center;
  background: var(--ink); color: var(--panel-solid);
  font-size: calc(var(--u) * 18); font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase;
  white-space: nowrap;
}
.corr.show { display: flex; }
.cell.pen .v { color: var(--penalty); }
.total {
  width: calc(var(--u) * 204);
  background: var(--accent); color: var(--accent-ink);
  border-left: none;
}
.total .k { color: inherit; opacity: 0.75; }
.total .v { font-size: calc(var(--u) * 44); font-weight: 800; margin-top: 0; letter-spacing: -0.01em; }
.total.irm .v { font-size: calc(var(--u) * 38); letter-spacing: 0.06em; }

/* sub line */
.sub {
  grid-row: 2; grid-column: 2;
  justify-self: start;
  height: calc(var(--u) * 40);
  padding: 0 calc(var(--u) * 30);
  background: var(--panel-2); color: var(--ink);
  display: flex; align-items: center; gap: calc(var(--u) * 14);
  font-size: calc(var(--u) * 20); font-weight: 500; white-space: nowrap;
  border-top: calc(var(--u) * 3) solid var(--accent);
  position: relative; z-index: 1;
}
.sub .dot { width: calc(var(--u) * 5); height: calc(var(--u) * 5); border-radius: 50%; background: var(--accent); }
.sub .st { color: var(--ink-dim); }
.sub .st strong { color: var(--ink); font-weight: 700; }
.sub.hidden { display: none; }
`;

const fmt = {
  d: (v) => v.toFixed(1),
  e: (v) => (Math.round(v * 1000) % 100 === 0 ? v.toFixed(1) : v.toFixed(3).replace(/0+$/, "").replace(/\.$/, ".0")),
  t: (v) => v.toFixed(3),
  h: (v) => v.toFixed(2),
  pen: (v) => `−${v.toFixed(1)}`,
  total: (v) => v.toFixed(3),
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const isColor = (v) => /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(v || "").trim());

function parseHex(hex) {
  const h = String(hex).trim().replace("#", "");
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}
const rgba = ({ r, g, b }, a = 1) => `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;
const mix = (c1, c2, t) => ({ r: Math.round(c1.r + (c2.r - c1.r) * t), g: Math.round(c1.g + (c2.g - c1.g) * t), b: Math.round(c1.b + (c2.b - c1.b) * t) });
function luminance({ r, g, b }) {
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/**
 * All CSS colours from the three configured ones.
 *  fg  – text; dimmed fg for secondary text; faint fg for dividers, stripes, header band
 *  bg  – panels (its alpha = panel opacity); sub-line a bit more transparent; shadow from a darkened bg
 *  acc – rank box, total, bars, highlighted row, rank numbers, LIVE badge;
 *        text on accent = fg or bg, whichever contrasts more with the accent
 */
function deriveColors(fgHex, bgHex, accHex) {
  const fg = parseHex(fgHex), bg = parseHex(bgHex), acc = parseHex(accHex);
  const accInk = contrast(acc, fg) >= contrast(acc, bg) ? fg : bg;
  return {
    "--ink": rgba(fg),
    "--ink-dim": rgba(fg, 0.68),
    "--panel": rgba(bg, bg.a),
    "--panel-solid": rgba(bg),
    "--panel-2": rgba(bg, bg.a * 0.85),
    "--accent": rgba(acc),
    "--accent-ink": rgba(accInk),
    "--penalty": rgba(fg),
    "--divider": rgba(fg, 0.12),
    "--shadow": rgba(mix(bg, { r: 0, g: 0, b: 0 }, 0.6), 0.35),
    "--hl": rgba(acc),
    "--hl-ink": rgba(accInk),
    "--rank-num": rgba(acc),
    "--thead": rgba(fg, 0.05),
    "--stripe": rgba(fg, 0.035),
    "--compact-rank": rgba(fg, 0.06),
    "--live": rgba(acc),
    "--live-ink": rgba(accInk),
  };
}

export default class SporttechResultLowerThird extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.data = { ...DEFAULTS };
    this.result = null;        // what the graphic currently shows / will show
    this.onAir = false;
    this.autoShown = false;    // on air because of autoShow (→ auto hide)
    this.currentStep = undefined;
    this._chain = Promise.resolve();
  }

  // ---------------------------------------------------------------- OGraf API

  async load(params = {}) {
    this.renderType = params.renderType;
    if (params.renderType && params.renderType !== "realtime") {
      return { statusCode: 400, statusMessage: "Only real-time rendering is supported (live data)." };
    }
    this.shadowRoot.innerHTML = `<style>${CSS}${TABLE_CSS}</style>
      <div class="l3" part="l3">
        <div class="rank" part="rank"></div>
        <div class="bar" part="bar"><div class="who"><div class="name"></div><div class="repr"></div></div><div class="scores"></div></div>
        <div class="sub" part="sub"></div>
        <div class="corr" part="correction"></div>
      </div>`;
    const $ = (s) => this.shadowRoot.querySelector(s);
    this.el = { l3: $(".l3"), rank: $(".rank"), bar: $(".bar"), who: $(".who"), name: $(".name"), repr: $(".repr"), scores: $(".scores"), sub: $(".sub"), corr: $(".corr") };
    const hooks = {
      anim: (...a) => this._anim(...a),
      labels: () => ({ total: this.data.labelTotal, routineShort: this.data.labelRoutineShort, noResults: this.data.labelNoResults }),
    };
    this.tables = {
      full: new TableLayer(this.shadowRoot, "full", hooks),
      compact: new TableLayer(this.shadowRoot, "compact", hooks),
    };
    this._applyData(params.data || {});
    this._connect();
    return { statusCode: 200 };
  }

  async dispose() {
    clearTimeout(this._holdTimer);
    this.feed?.stop();
    Object.values(this.tables || {}).forEach((t) => t.dispose());
    this.shadowRoot.innerHTML = "";
    return { statusCode: 200 };
  }

  updateAction(params = {}) {
    return this._serial(async () => {
      const before = this._sourceKey();
      const namesBefore = JSON.stringify(this.data.competitionNames);
      this._applyData(params.data || {});
      if (this._sourceKey() !== before) this._connect();
      else if (JSON.stringify(this.data.competitionNames) !== namesBefore) this._applyNames();
      if (this.result) this._render(this.result);  // style/label changes
      return { statusCode: 200 };
    });
  }

  playAction(params = {}) {
    return this._serial(async () => {
      const target = Number.isInteger(params.goto) && params.goto >= 0
        ? params.goto
        : (this.currentStep ?? -1) + (Number.isInteger(params.delta) ? params.delta : 1);
      if (target >= 1) {                       // past the single step → end
        this.pendingPlay = false;
        await this._out(params.skipAnimation);
        this.currentStep = undefined;
        return { statusCode: 200, currentStep: undefined };
      }
      clearTimeout(this._holdTimer);
      this.currentStep = 0;
      if (!this.result) this.pendingPlay = true;
      await this._in(params.skipAnimation);
      this._holdIfAuto();
      return { statusCode: 200, currentStep: 0 };
    });
  }

  stopAction(params = {}) {
    return this._serial(async () => {
      clearTimeout(this._holdTimer);
      this.pendingPlay = false;
      await Promise.all([
        this._out(params.skipAnimation),
        this.tables.full.hide(params.skipAnimation),
        this.tables.compact.hide(params.skipAnimation),
      ]);
      this.currentStep = undefined;
      return { statusCode: 200 };
    });
  }

  customAction(params = {}) {
    return this._serial(async () => {
      if (params.id === "showLatest") {
        // Re-show the latest result with the auto-hide timer, like a fresh publish.
        if (this.feed?.latest) this.result = this.feed.latest;
        await this._autoIn(params.skipAnimation);
        return { statusCode: 200 };
      }
      if (params.id === "showTable") return this._showTable(params.payload || {}, params.skipAnimation);
      if (params.id === "hideTable") {
        const which = (params.payload || {}).layout || "all";
        await Promise.all(Object.entries(this.tables)
          .filter(([k]) => which === "all" || which === k)
          .map(([, t]) => t.hide(params.skipAnimation)));
        return { statusCode: 200 };
      }
      return { statusCode: 404, statusMessage: `Unknown custom action "${params.id}"` };
    });
  }

  async _showTable(p, skip) {
    if (this.feed && !this.feed.hasData && !(await this.feed.waitForData(10000))) {
      const st = this.feed.status || {};
      return { statusCode: 503, statusMessage: `No data from sporttech yet – connection ${st.state}: ${st.detail}` };
    }
    const model = this.feed?.model || {};
    // "full" | "compact-left" | "compact-right" (legacy: layout "compact" + side)
    const layout = String(p.layout || "full").startsWith("compact") ? "compact" : "full";
    const side = p.layout === "compact-left" ? "left"
      : p.layout === "compact-right" ? "right"
      : p.side === "left" ? "left" : "right";
    let stageId = p.stageId;
    if (stageId === "" || stageId == null) stageId = this.result?.stageId;   // default: stage of latest result
    if (stageId == null) stageId = listStages(model, this.data.competitionNames)[0]?.id;
    const table = stageId != null ? buildStageTable(model, String(stageId), this.data.competitionNames) : null;
    if (!table) return { statusCode: 404, statusMessage: `Stage ${stageId ?? "?"} not found in this event. Stages: ${listStages(model, this.data.competitionNames).map((s) => s.id).join(", ")}` };
    if (layout === "full" && this.onAir) {           // the big table owns the screen
      clearTimeout(this._holdTimer);
      await this._out(skip);
    }
    const other = this.tables[layout === "full" ? "compact" : "full"];
    if (other.visible) await other.hide(skip);      // the two tables never share the screen
    await this.tables[layout].show(table, {
      side,
      rows: p.rows, pageSeconds: p.pageSeconds, holdSeconds: p.holdSeconds,
    }, skip);
    return { statusCode: 200 };
  }

  /** Name overrides changed: rebuild what's shown, without reconnecting. */
  _applyNames() {
    const model = this.feed?.model;
    if (!model) return;
    this.feed.opts.competitionNames = this.data.competitionNames;
    if (this.result) this.result = buildResult(model, String(this.result.frameId), this.data.competitionNames) || this.result;
    if (this.feed.latest) this.feed.latest = buildResult(model, String(this.feed.latest.frameId), this.data.competitionNames) || this.feed.latest;
    for (const t of Object.values(this.tables)) {
      if (t.stageId == null) continue;
      const fresh = buildStageTable(model, String(t.stageId), this.data.competitionNames);
      if (fresh) t.refresh(fresh);
    }
  }

  /** Connection state for operators/tools: { state, detail, at, hasData, url } */
  getStatus() {
    return { ...(this.feed?.status || {}), hasData: !!this.feed?.hasData, url: this.feed?.url || null, stream: this.feed?.stats || null };
  }

  /** Stages of the connected event, for controllers/tools: [{id, competition, stage, label}] */
  getStages() { return listStages(this.feed?.model || {}, this.data.competitionNames); }

  async goToTime() { return { statusCode: 501, statusMessage: "Non-real-time rendering not supported" }; }
  async setActionsSchedule() { return { statusCode: 501, statusMessage: "Non-real-time rendering not supported" }; }

  // ---------------------------------------------------------------- data

  _applyData(d) {
    this.data = { ...DEFAULTS, ...this.data, ...d };
    const cm = Number(this.data.compactMargin);
    this.style.setProperty("--compact-margin", String(Number.isFinite(cm) && cm >= 0 ? cm : DEFAULTS.compactMargin));
    const pick = (key) => (isColor(this.data[key]) ? this.data[key] : DEFAULTS[key]);   // invalid → default
    const vars = deriveColors(pick("foregroundColor"), pick("backgroundColor"), pick("accentColor"));
    for (const [cssVar, value] of Object.entries(vars)) this.style.setProperty(cssVar, value);
  }

  _sourceKey() {
    const d = this.data;
    return [d.eventId, d.ovsUrl, d.stageIds, d.competitionIds, d.transport, d.pollSeconds].join("|");
  }

  _connect() {
    this.feed?.stop();
    this.feed = new LiveResults({
      ...this.data,
      onStatus: (state, detail) => console.info(`[sporttech-l3] ${state}: ${detail}`),
      onResult: (r, { isNew }) => this._serial(() => this._onResult(r, isNew)),
      onModel: (model) => {
        for (const t of Object.values(this.tables || {})) {
          if (t.visible && t.stageId != null) {
            const fresh = buildStageTable(model, String(t.stageId), this.data.competitionNames);
            if (fresh) t.refresh(fresh);
          }
        }
      },
      onRefresh: (r) => this._serial(async () => {
        if (this.result?.frameId === r.frameId) {
          this.result = r;
          if (this.onAir) this._render(r);     // e.g. rank settles after other publishes
        }
      }),
    });
    this.feed.start();
  }

  async _onResult(r, isNew) {
    this.result = r;
    if (this.pendingPlay) {                    // play arrived before the data (e.g. controller plays on load)
      this.pendingPlay = false;
      await this._in(false);
      this._holdIfAuto();
    } else if (this.onAir) {
      await this._swap(r);
      if (this.autoShown) this._armHold();
    } else if (isNew && this.data.autoShow && !this.tables.full.visible) {
      await this._autoIn(false);
    } else {
      this._render(r);
    }
  }

  async _autoIn(skip) {
    if (!this.result) return;
    if (this.onAir) {
      await this._swap(this.result, skip);
      if (this.autoShown) this._armHold();    // operator-played stays up
    } else {
      await this._in(skip);
      this.autoShown = true;
      this._armHold();
    }
  }

  /** With Auto show on, everything that appears fades out after the hold time – also after playAction. */
  _holdIfAuto() {
    if (!this.onAir) return;
    this.autoShown = !!this.data.autoShow;
    if (this.autoShown) this._armHold();
  }

  _armHold() {
    clearTimeout(this._holdTimer);
    const s = Number(this.data.holdSeconds);
    if (s > 0) this._holdTimer = setTimeout(() => this._serial(() => this.autoShown && this._out(false)), s * 1000);
  }

  // ---------------------------------------------------------------- rendering

  _render(r) {
    const d = this.data, el = this.el;
    el.rank.textContent = r.rank ?? "–";
    el.rank.classList.toggle("none", r.rank == null);

    const names = r.names.length ? r.names : [{ given: "", surname: "" }];
    const nameHtml = names.length > 1
      ? names.map((n) => `<b>${esc(n.surname)}</b>`).join(" / ")
      : `${esc(names[0].given)} <b>${esc(names[0].surname)}</b>`;
    el.name.innerHTML = nameHtml;
    const nameLen = names.map((n) => (names.length > 1 ? n.surname : `${n.given} ${n.surname}`)).join(" / ").length;
    el.name.classList.toggle("long", nameLen > 26);
    el.repr.textContent = names.length > 1
      ? [names.map((n) => n.given).join(" / "), r.representing.join(" / ")].filter(Boolean).join("  ·  ")
      : r.representing.join(" / ");

    const cells = [];
    if (d.showBreakdown && !r.irm) {
      if (r.d != null) cells.push(["d", "D", fmt.d(r.d)]);
      if (r.e != null) cells.push(["e", "E", fmt.e(r.e)]);
      const lbl = scoreLabels(r.discipline);
      if (r.t != null) cells.push(["t", lbl.t, fmt.t(r.t)]);
      if (r.h != null) cells.push(["h", lbl.h, fmt.h(r.h)]);
      if (r.bonus) cells.push(["bonus", "Bon", `+${r.bonus.toFixed(1)}`]);
      if (r.penalty) cells.push(["pen", d.labelPenalty, fmt.pen(r.penalty)]);
    }
    cells.push(r.irm ? ["total irm", d.labelTotal, r.irm] : ["total", d.labelTotal, fmt.total(r.total)]);
    el.scores.innerHTML = cells
      .map(([c, k, v]) => `<div class="cell ${c}"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`)
      .join("");

    const parts = [r.competition, r.stage].filter(Boolean).map(esc);
    if (r.routine && r.routines > 1) parts.push(`${esc(d.labelRoutine)} ${r.routine}/${r.routines}`);
    let sub = parts.join(` <span class="dot"></span> `);
    if (r.routines > 1 && r.stageTotal != null && r.routine > 1) {
      sub += ` <span class="dot"></span> <span class="st">${esc(d.labelStageTotal)} <strong>${fmt.total(r.stageTotal)}</strong></span>`;
    }
    el.sub.innerHTML = sub;
    this._placeCorrection(r);
    el.sub.classList.toggle("hidden", !d.showSubline || !parts.length);
  }

  /** Show/position the inverted "Correction" box exactly under the total cell. */
  _placeCorrection(r) {
    const { corr, bar, scores } = this.el;
    const on = !!r?.correction;
    corr.classList.toggle("show", on);
    if (!on) return;
    corr.textContent = this.data.labelCorrection;
    const total = scores.querySelector(".cell.total");
    if (!total) return;
    corr.style.left = `${bar.offsetLeft + total.offsetLeft}px`;
    corr.style.width = `${total.offsetWidth}px`;
    corr.style.top = `${bar.offsetTop + bar.offsetHeight}px`;
  }

  _corrIn(skip, delay = 0) {
    if (!this.el.corr.classList.contains("show")) return Promise.resolve();
    return this._anim(this.el.corr, [{ transform: "translateY(-100%)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 350, delay }, skip);
  }

  /** The changed value(s) grow to 120 % and back, three times – scale only, so the cell keeps its size. */
  _pulseChanged(r, skip) {
    if (skip || !r?.correction) return;
    for (const key of r.correction.changed) {
      const v = this.el.scores.querySelector(`.cell.${key} .v`);
      v?.animate([{ transform: "scale(1)" }, { transform: "scale(1.2)" }, { transform: "scale(1)" }],
                 { duration: 600, iterations: 3, easing: "ease-in-out" });
    }
  }

  // ---------------------------------------------------------------- animation

  _anim(node, frames, opts, skip) {
    if (!node) return Promise.resolve();
    const a = node.animate(frames, { fill: "both", easing: "cubic-bezier(.2,.8,.2,1)", ...opts });
    if (skip) a.finish();
    return a.finished.catch(() => {});
  }

  _content() {
    return [this.el.who, ...this.el.scores.children];
  }

  async _in(skip = false) {
    if (this.onAir || !this.result) return;
    this._render(this.result);
    this.onAir = true;
    const { l3, rank, bar, sub } = this.el;
    l3.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    l3.classList.add("on");
    const jobs = [
      this._anim(rank, [{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1 }], { duration: 350 }, skip),
      this._anim(bar, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { duration: 500, delay: 150 }, skip),
      this._anim(sub, [{ transform: "translateY(-100%)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 400, delay: 500 }, skip),
      this._corrIn(skip, 650),
      ...this._content().map((n, i) =>
        this._anim(n, [{ opacity: 0, transform: "translateY(30%)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 350, delay: 380 + i * 45 }, skip)),
    ];
    await Promise.all(jobs);
    this._pulseChanged(this.result, skip);
  }

  async _out(skip = false) {
    if (!this.onAir) return;
    this.onAir = false;
    this.autoShown = false;
    const { l3, rank, bar, sub, corr } = this.el;
    const ease = { easing: "cubic-bezier(.6,0,.8,.2)" };
    await Promise.all([
      ...this._content().map((n) => this._anim(n, [{ opacity: 1 }, { opacity: 0 }], { duration: 180, ...ease }, skip)),
      this._anim(corr, [{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-100%)", opacity: 0 }], { duration: 220, ...ease }, skip),
      this._anim(sub, [{ transform: "translateY(0)" }, { transform: "translateY(-100%)", opacity: 0 }], { duration: 250, ...ease }, skip),
      this._anim(bar, [{ clipPath: "inset(0 0% 0 0)" }, { clipPath: "inset(0 100% 0 0)" }], { duration: 300, delay: 120, ...ease }, skip),
      this._anim(rank, [{ transform: "scaleY(1)", opacity: 1 }, { transform: "scaleY(0)", opacity: 0 }], { duration: 200, delay: 300, ...ease }, skip),
    ]);
    if (!this.onAir) l3.classList.remove("on");
  }

  /** Change content while on air: fade out, re-layout (animating the width), fade in. */
  async _swap(r, skip = false) {
    const { bar, rank, corr } = this.el;
    await Promise.all([
      ...this._content().map((n) => this._anim(n, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-20%)" }], { duration: 200 }, skip)),
      this._anim(rank, [{ transform: "scaleY(1)" }, { transform: "scaleY(0)" }], { duration: 200 }, skip),
      corr.classList.contains("show")
        ? this._anim(corr, [{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-100%)", opacity: 0 }], { duration: 200 }, skip)
        : Promise.resolve(),
    ]);
    const w0 = bar.getBoundingClientRect().width;
    this._render(r);
    const w1 = bar.getBoundingClientRect().width;
    await Promise.all([
      this._anim(bar, [{ width: `${w0}px` }, { width: `${w1}px` }], { duration: 300, fill: "none" }, skip),
      this._anim(rank, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 300 }, skip),
      this._corrIn(skip, 250),
      ...this._content().map((n, i) =>
        this._anim(n, [{ opacity: 0, transform: "translateY(30%)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 300, delay: 60 + i * 35 }, skip)),
    ]);
    this._pulseChanged(r, skip);
  }

  // Run graphic operations one at a time, in call order.
  _serial(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.catch((err) => console.error("[sporttech-l3]", err));
    return run;
  }
}
