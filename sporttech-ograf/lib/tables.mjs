/**
 * Score table layers for the sporttech lower-third graphic.
 *
 *  "full"    – centred standings table with per-routine (or D/E/T/H) columns, paged
 *  "compact" – narrow top-N standings at the left or right edge
 *
 * Both are laid out on a 1920×1080 grid (var(--u) = 1px at 1080p) and update live.
 */

import { scoreLabels } from "./sporttech-data.mjs";

export const TABLE_CSS = /* css */ `
.tbl { position: absolute; visibility: hidden; color: var(--ink); }
.tbl.on { visibility: visible; }
.tbl .row { display: flex; align-items: center; position: relative; }
.tbl .num { font-variant-numeric: tabular-nums; text-align: right; }
.tbl .hl { background: var(--hl) !important; color: var(--hl-ink); }
.tbl .hl .dim, .tbl .hl .rk { color: inherit; opacity: 0.8; }
.tbl .dim { color: var(--ink-dim); }
/* text that gets "…" needs overflow:hidden – give it room for descenders (g, j, p, y) in any font */
.tbl .ttl .a, .tbl .ttl .b, .tbl .nm, .tbl .rp, .tbl .head .a { line-height: 1.3; }

/* ---------- full ---------- */
.tbl.full {
  left: 50%; top: calc(var(--u) * 110);
  width: calc(var(--u) * 1600); margin-left: calc(var(--u) * -800);
  background: var(--panel);
  box-shadow: 0 calc(var(--u) * 16) calc(var(--u) * 48) var(--shadow);
}
.full .head {
  display: flex; align-items: center; gap: calc(var(--u) * 24);
  padding: calc(var(--u) * 20) calc(var(--u) * 40) calc(var(--u) * 18) calc(var(--u) * 40);
  border-left: calc(var(--u) * 12) solid var(--accent);
}
.full .ttl { flex: 1; min-width: 0; }
.full .ttl .a { font-size: calc(var(--u) * 44); font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.full .ttl .b { font-size: calc(var(--u) * 24); color: var(--ink-dim); margin-top: 0; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.full .pg { font-size: calc(var(--u) * 22); color: var(--ink-dim); font-weight: 600; font-variant-numeric: tabular-nums; }
.live {
  font-size: calc(var(--u) * 18); font-weight: 800; letter-spacing: 0.14em;
  padding: calc(var(--u) * 5) calc(var(--u) * 12); border-radius: calc(var(--u) * 4);
  background: var(--live); color: var(--live-ink);
}
.full .cols {
  height: calc(var(--u) * 44); padding: 0 calc(var(--u) * 40) 0 calc(var(--u) * 52);
  font-size: calc(var(--u) * 16); font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;
  color: var(--ink-dim); background: var(--thead);
}
.full .body { padding: 0 0 calc(var(--u) * 14) 0; }
.full .r {
  height: calc(var(--u) * 62); padding: 0 calc(var(--u) * 40) 0 calc(var(--u) * 52);
  font-size: calc(var(--u) * 30);
}
.full .r:nth-child(even) { background: var(--stripe); }
.full .rk { width: calc(var(--u) * 76); font-weight: 800; color: var(--rank-num); text-align: left; }
.full .nm { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: calc(var(--u) * 20); }
.full .nm b { font-weight: 800; text-transform: uppercase; }
.full .rp { width: calc(var(--u) * 360); font-size: calc(var(--u) * 22); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.full .sc { width: calc(var(--u) * 118); font-size: calc(var(--u) * 28); }
.full .cols .sc { font-size: inherit; }
.full .tt { width: calc(var(--u) * 160); font-weight: 800; }
.full .cols .rk { color: inherit; font-weight: inherit; }
.full .cols .tt { font-weight: inherit; }

/* ---------- compact ---------- */
.tbl.compact {
  top: calc(var(--u) * 110);
  width: calc(var(--u) * 470);
  background: var(--panel);
  box-shadow: 0 calc(var(--u) * 10) calc(var(--u) * 30) var(--shadow);
}
.tbl.compact.right { right: calc(var(--u) * var(--compact-margin, 120)); }
.tbl.compact.left  { left: calc(var(--u) * var(--compact-margin, 120)); }
.compact .head {
  padding: calc(var(--u) * 16) calc(var(--u) * 22) calc(var(--u) * 14);
  border-top: calc(var(--u) * 6) solid var(--accent);
}
.compact .head .a { font-size: calc(var(--u) * 24); font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.compact .head .b { display: flex; align-items: center; gap: calc(var(--u) * 10); font-size: calc(var(--u) * 18); color: var(--ink-dim); margin-top: calc(var(--u) * 4); font-weight: 500; }
.compact .head .live { font-size: calc(var(--u) * 13); padding: calc(var(--u) * 3) calc(var(--u) * 8); }
.compact .r { height: calc(var(--u) * 46); font-size: calc(var(--u) * 23); border-top: calc(var(--u) * 1) solid var(--divider); }
.compact .rk {
  width: calc(var(--u) * 54); align-self: stretch; display: grid; place-items: center;
  font-weight: 800; background: var(--compact-rank); color: var(--ink);
}
.compact .nm { flex: 1; min-width: 0; padding: 0 calc(var(--u) * 14); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.compact .nm b { font-weight: 800; text-transform: uppercase; }
.compact .rp { font-size: calc(var(--u) * 16); margin-left: calc(var(--u) * 8); }
.compact .tt { width: calc(var(--u) * 104); padding-right: calc(var(--u) * 18); font-weight: 700; }
.compact .gap { height: calc(var(--u) * 14); justify-content: center; color: var(--ink-dim); font-size: calc(var(--u) * 14); line-height: 1; letter-spacing: 0.3em; }
.compact .empty, .full .empty { padding: calc(var(--u) * 20) calc(var(--u) * 22); color: var(--ink-dim); font-size: calc(var(--u) * 22); }
`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f3 = (v) => (v == null ? "–" : v.toFixed(3));
const f1 = (v) => (v == null ? "–" : v.toFixed(1));
const f2 = (v) => (v == null ? "–" : v.toFixed(2));

function fullName(names) {
  return names.length > 1
    ? names.map((n) => `<b>${esc(n.surname)}</b>`).join(" / ")
    : `${esc(names[0]?.given)} <b>${esc(names[0]?.surname)}</b>`;
}
function shortName(names) {
  return names.length > 1
    ? names.map((n) => `<b>${esc(n.surname)}</b>`).join(" / ")
    : `<b>${esc(names[0]?.surname)}</b> ${esc((names[0]?.given || "").slice(0, 1))}${names[0]?.given ? "." : ""}`;
}
function routineCell(r) {
  if (!r) return "–";
  return r.irm || f3(r.total);
}

export class TableLayer {
  /** kind: "full" | "compact" */
  constructor(root, kind, hooks) {
    this.kind = kind;
    this.hooks = hooks; // { anim(node, frames, opts, skip), labels() }
    this.el = document.createElement("div");
    this.el.className = `tbl ${kind}`;
    this.el.setAttribute("part", `table-${kind}`);
    root.appendChild(this.el);
    this.visible = false;
    this.opts = {};
    this.table = null;
    this.page = 0;
    this._chain = Promise.resolve();
  }

  get stageId() { return this.table?.stageId; }

  show(table, opts, skip) {
    return this._serial(async () => {
      const sameStage = this.visible && this.table?.stageId === table.stageId;
      this.opts = { ...opts };
      if (!sameStage) this.page = 0;
      this.table = table;
      clearTimeout(this._holdTimer);
      if (this.visible) await this._swap(skip);
      else await this._in(skip);
      this._armTimers();
    });
  }

  hide(skip) {
    return this._serial(async () => {
      clearTimeout(this._holdTimer);
      clearInterval(this._pageTimer);
      await this._out(skip);
    });
  }

  /** Live data changed. Re-render quietly; animate only rows that changed. */
  refresh(table) {
    return this._serial(async () => {
      if (!this.visible) { this.table = table; return; }
      const before = JSON.stringify(this.table);
      this.table = table;
      if (JSON.stringify(table) === before) return;
      const prevPages = this._pages();
      if (this.kind === "full" && table.latestPerformanceId != null) {
        // jump to the page showing the athlete who just scored
        const i = table.rows.findIndex((r) => r.performanceId === table.latestPerformanceId);
        if (i >= 0) this.page = Math.floor(i / this._rowsPerPage());
      }
      this.page = Math.min(this.page, Math.max(0, this._pages() - 1));
      await this._swap(false, prevPages === this._pages());
    });
  }

  dispose() {
    clearTimeout(this._holdTimer);
    clearInterval(this._pageTimer);
  }

  // ------------------------------------------------------------- internals

  _rowsPerPage() {
    const def = this.kind === "full" ? 10 : 8;
    const n = Number(this.opts.rows);
    return Math.max(3, Math.min(this.kind === "full" ? 12 : 14, Number.isFinite(n) && n > 0 ? n : def));
  }

  _pages() {
    if (this.kind !== "full" || !this.table) return 1;
    return Math.max(1, Math.ceil(this.table.rows.length / this._rowsPerPage()));
  }

  _armTimers() {
    clearInterval(this._pageTimer);
    clearTimeout(this._holdTimer);
    const ps = Number(this.opts.pageSeconds ?? 8);
    if (this.kind === "full" && ps > 0) {
      this._pageTimer = setInterval(() => this._serial(async () => {
        if (!this.visible || this._pages() < 2) return;
        this.page = (this.page + 1) % this._pages();
        await this._swap(false);
      }), ps * 1000);
    }
    const hs = Number(this.opts.holdSeconds || 0);
    if (hs > 0) this._holdTimer = setTimeout(() => this.hide(false), hs * 1000);
  }

  _render() {
    const t = this.table;
    const L = this.hooks.labels();
    const sub = [t.stage, t.eventTitle].filter(Boolean).map(esc).join("  ·  ");
    const live = t.inProgress ? `<span class="live">LIVE</span>` : "";
    if (this.kind === "full") {
      const per = this._rowsPerPage();
      const rows = t.rows.slice(this.page * per, this.page * per + per);
      const multi = t.routineCount > 1;
      // single-routine stages: D, E and – only if any athlete has a value – ToF/Syn and HD
      const lbl = scoreLabels(t.discipline);
      const has = (k) => t.rows.some((r) => r.routines[0] && !r.routines[0].irm && r.routines[0][k] != null);
      const parts = [["d", "D", f1], ["e", "E", f1], ["t", lbl.t, f3], ["h", lbl.h, f2]].filter(([k]) => k === "d" || k === "e" || has(k));
      const scoreHead = multi
        ? Array.from({ length: t.routineCount }, (_, i) => `<span class="sc num">${esc(L.routineShort)}${i + 1}</span>`).join("")
        : parts.map(([, label]) => `<span class="sc num">${esc(label)}</span>`).join("");
      const pages = this._pages();
      this.el.innerHTML = `
        <div class="head"><div class="ttl"><div class="a">${esc(t.competition)}</div><div class="b">${sub}</div></div>
          ${live}${pages > 1 ? `<span class="pg">${this.page + 1}/${pages}</span>` : ""}</div>
        <div class="row cols"><span class="rk">#</span><span class="nm"></span><span class="rp"></span>${scoreHead}<span class="tt num">${esc(L.total)}</span></div>
        <div class="body">${rows.length ? rows.map((r) => {
          const hl = r.performanceId === t.latestPerformanceId ? " hl" : "";
          const sc = multi
            ? r.routines.map((x) => `<span class="sc num">${routineCell(x)}</span>`).join("")
            : (() => { const x = r.routines[0] || {}; return parts
                .map(([k, , f]) => `<span class="sc num">${x.irm ? "" : x[k] == null ? "–" : f(x[k])}</span>`).join(""); })();
          const total = r.routines.length === 1 && r.routines[0]?.irm ? r.routines[0].irm : f3(r.total);
          return `<div class="row r${hl}" data-p="${r.performanceId}"><span class="rk">${r.rank ?? ""}</span><span class="nm">${fullName(r.names)}</span><span class="rp dim">${esc(r.representing.join(" / "))}</span>${sc}<span class="tt num">${total}</span></div>`;
        }).join("") : `<div class="empty">${esc(L.noResults)}</div>`}</div>`;
    } else {
      const per = this._rowsPerPage();
      let rows = t.rows.slice(0, per);
      let gapBefore = -1;
      const hi = t.rows.findIndex((r) => r.performanceId === t.latestPerformanceId);
      if (hi >= per) { rows = [...t.rows.slice(0, per - 1), t.rows[hi]]; gapBefore = per - 1; }
      this.el.classList.toggle("left", this.opts.side === "left");
      this.el.classList.toggle("right", this.opts.side !== "left");
      this.el.innerHTML = `
        <div class="head"><div class="a">${esc(t.competition)}</div><div class="b">${esc(t.stage)}${live}</div></div>
        <div class="body">${rows.length ? rows.map((r, i) => {
          const hl = r.performanceId === t.latestPerformanceId ? " hl" : "";
          const total = r.routines.length === 1 && r.routines[0]?.irm ? r.routines[0].irm : f3(r.total);
          return `${i === gapBefore ? `<div class="row gap">•••</div>` : ""}<div class="row r${hl}" data-p="${r.performanceId}"><span class="rk">${r.rank ?? ""}</span><span class="nm">${shortName(r.names)}</span><span class="tt num">${total}</span></div>`;
        }).join("") : `<div class="empty">${esc(L.noResults)}</div>`}</div>`;
    }
  }

  _rows() { return [...this.el.querySelectorAll(".body > .row, .body > .empty")]; }

  async _in(skip) {
    const A = this.hooks.anim;
    this._render();
    this.visible = true;
    this.el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    this.el.classList.add("on");
    const fromX = this.kind === "compact" ? (this.opts.side === "left" ? -40 : 40) : 0;
    const panel = this.kind === "full"
      ? A(this.el, [{ opacity: 0, transform: "scale(0.97)" }, { opacity: 1, transform: "scale(1)" }], { duration: 400 }, skip)
      : A(this.el, [{ opacity: 0, transform: `translateX(calc(var(--u) * ${fromX}))` }, { opacity: 1, transform: "translateX(0)" }], { duration: 400 }, skip);
    const head = A(this.el.querySelector(".head"), [{ opacity: 0, transform: "translateY(-12px)" }, { opacity: 1, transform: "none" }], { duration: 350, delay: 150 }, skip);
    const rows = this._rows().map((n, i) =>
      A(n, [{ opacity: 0, transform: "translateX(-16px)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: 260 + i * 40 }, skip));
    await Promise.all([panel, head, ...rows]);
  }

  async _out(skip) {
    if (!this.visible) return;
    this.visible = false;
    const A = this.hooks.anim;
    const toX = this.kind === "compact" ? (this.opts.side === "left" ? -40 : 40) : 0;
    await A(this.el,
      this.kind === "full"
        ? [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.97)" }]
        : [{ opacity: 1, transform: "translateX(0)" }, { opacity: 0, transform: `translateX(calc(var(--u) * ${toX}))` }],
      { duration: 350, easing: "cubic-bezier(.6,0,.8,.2)" }, skip);
    if (!this.visible) this.el.classList.remove("on");
  }

  /** Re-render while on air. quiet=true: only changed rows flash, no full row fade. */
  async _swap(skip, quiet = false) {
    const A = this.hooks.anim;
    const before = new Map(this._rows().map((n) => [n.dataset.p, n.textContent]));
    if (!quiet) {
      await Promise.all(this._rows().map((n) => A(n, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 }, skip)));
    }
    this._render();
    const rows = this._rows();
    await Promise.all(rows.map((n, i) => {
      if (quiet && before.get(n.dataset.p) === n.textContent && !n.classList.contains("hl")) return Promise.resolve();
      return A(n, [{ opacity: 0, transform: "translateX(-12px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: quiet ? 0 : i * 30 }, skip);
    }));
  }

  _serial(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.catch((e) => console.error("[sporttech-table]", e));
    return run;
  }
}
