/**
 * sporttech.io OVS live data for OGraf graphics.
 *
 * Connects to an event's OVS API (Server-Sent Events via EventSource with automatic reconnect, or polling if configured),
 * keeps the event graph up to date, and reports each newly published routine
 * as a decoded result object.
 *
 * Protocol notes (from sporttech's own adapter, github.com/sporttech/sporttechio-ovs-api-ext):
 *  - GET <ovs>/api/event?fetch_…=true  → full graph; same URL as SSE → snapshot, then patches
 *  - accept-b64-gzip=true  → message data may be "BASE64/GZIP:<base64 gzip json>"
 *  - accept-sse-chunks=true → big messages arrive as "chunk" events {chunkId,total,index,payload}
 *  - patches: {"Coll": {"deleted": [ids]}} removes items, "invalidated": [keys] removes fields,
 *    arrays are replaced, objects merged.
 */

export const VERSION = "1.0.13";
const log = (...a) => console.info("[sporttech]", ...a);

const FETCH_FLAGS = [
  "event_competitions", "competition_stages", "stage_groups",
  "group_performances", "performance_frames", "performance_athletes",
].map((f) => `fetch_${f}=true`).join("&");

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export const DISCIPLINES = { 0: "TRA", 1: "SYN", 2: "DMT", 3: "TUM", 4: "TEAM" };
/** Labels of the 3rd/4th score parts per discipline (fields TimeTMS_G / Displacement_G). */
export const SCORE_LABELS = {
  TRA: { t: "ToF", h: "HD" },
  SYN: { t: "Syn", h: "HD" },   // in synchro the "time" field holds the synchronisation score
  DMT: { t: "ToF", h: "HD" },   // DMT/TUM routines carry neither value; the columns are hidden
  TUM: { t: "ToF", h: "HD" },
};
export const scoreLabels = (discipline) => SCORE_LABELS[discipline] || { t: "ToF", h: "HD" };

export const STAGE_KINDS = {
  0: "Qualification", 1: "Quarter-final", 2: "Semi-final", 3: "Final",
  4: "Team semi-final", 5: "Team final", 6: "Qualification 2", 7: "Final 2", 8: "Final 1",
};
const FRAME_PUBLISHED = 3, FRAME_FAILED = 4;
const IRM = { 1: "DNS", 2: "BLOCKED", 3: "FSF", 4: "DNF", 5: "DSQ", 6: "DQB", 7: "DNC" };
const AVG_CALC_OPTIONS = [3, 16, 17]; // CalcCroppedAvg, CalcAvgX2, CalcAvgX3 → E on a /1000 scale

/** "0aaa…", "https://sporttech.io/events/0aaa…/ovs/…" → OVS base URL. ovsUrl wins if set. */
export function resolveOvsBase({ eventId = "", ovsUrl = "" } = {}) {
  if (ovsUrl && ovsUrl.trim()) return ovsUrl.trim().replace(/\/+$/, "");
  const m = String(eventId).match(UUID_RE);
  return m ? `https://sporttech.io/events/${m[0].toLowerCase()}/ovs` : null;
}

// ------------------------------------------------------------------ merging

export function applyUpdate(model, update) {
  for (const [coll, value] of Object.entries(update)) {
    if (value && typeof value === "object" && Array.isArray(value.deleted) && model[coll]) {
      for (const id of value.deleted) delete model[coll][String(id)];
    }
  }
  merge(model, update);
  return model;
}

function merge(dst, src) {
  if (Array.isArray(src.invalidated)) for (const k of src.invalidated) delete dst[k];
  for (const [k, v] of Object.entries(src)) {
    if (k === "invalidated" || k === "deleted") continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      if (!dst[k] || typeof dst[k] !== "object" || Array.isArray(dst[k])) dst[k] = {};
      merge(dst[k], v);
    } else {
      dst[k] = v;
    }
  }
}

// ------------------------------------------------------------------ name overrides

const norm = (x) => String(x ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Display title of a competition. `overrides` is the config table
 * [{ sporttech: "<sporttech title or competition ID>", display: "<shown instead>" }].
 * Rows match the competition ID exactly or the sporttech title (case and extra
 * spaces ignored). No match, or an empty display name → the sporttech title.
 */
export function competitionTitle(comp, overrides) {
  const title = comp?.Title || "";
  if (!Array.isArray(overrides) || !comp) return title;
  for (const row of overrides) {
    const key = norm(row?.sporttech), shown = String(row?.display ?? "").trim();
    if (!key || !shown) continue;
    if (key === norm(comp.ID) || key === norm(title)) return shown;
  }
  return title;
}

// ------------------------------------------------------------------ decoding

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gunzipToText(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}

async function decodePayload(text) {
  const PREFIX = "BASE64/GZIP:";
  if (text.startsWith(PREFIX)) return gunzipToText(b64ToBytes(text.slice(PREFIX.length)));
  return text;
}

function rulesSubtype(rulesCode = "") {
  const parts = rulesCode.split(".");
  return parts.length === 4 ? parts[2] : undefined;
}

/** Decode a frame's fixed-point integers (see sporttech.py frame_scores for derivation). */
export function decodeScores(frame, rulesCode, stage = {}) {
  const syn = frame.Discipline_G === 1;
  const rawD = frame.DifficultyT_G ?? 0;
  let rawE = frame.ETotalT_G || 0;
  const rawT = frame.TimeTMS_G || 0;
  const rawH = frame.Displacement_G || 0;
  let e, t;
  if (syn) {
    e = rawE / 1000;
    t = (2 * rawT) / 100;
  } else {
    if (!["2017", "2022"].includes(rulesSubtype(rulesCode))) rawE *= 3;
    const avg = (stage.CalcOptions || []).some((o) => AVG_CALC_OPTIONS.includes(o));
    e = rawE / (avg ? 1000 : 10);
    t = rawT / 1000;
  }
  return {
    total: (frame.MarkTTT_G || 0) / 1000,
    d: rawD === -1 ? null : rawD / 10,
    e,
    t: t || null,
    h: rawH / 100 || null,
    bonus: (frame.BonusT || 0) / 10,
    penalty: ((frame.PenaltyT || 0) + (frame.DPenaltyT || 0)) / 10,
    irm: frame.State === FRAME_FAILED ? IRM[frame.SubState] || "DNF" : null,
  };
}

/** ChangeLog keys of a publish line → result/cell keys */
const CHANGELOG_KEYS = { D: "d", E: "e", TMS: "t", DISP: "h", B: "bonus", P: "pen", T: "total" };

/**
 * Detect a corrected (re-published) routine from the frame's ChangeLog.
 * Every publish writes a line like "(e17673) T: 44850, E: 120, D: 106, DISP: 850, TMS: 13750, B: 0, P: 0".
 * With two or more such lines the routine was corrected; the last two are compared.
 * Returns null, or { changed: ["d", ...] } – component keys first; "total" only if nothing else changed.
 */
export function parseCorrection(changeLog) {
  if (!changeLog) return null;
  const snaps = [];
  for (const line of String(changeLog).split("\n")) {
    const m = /\(e\d+\)\s*(.*)$/.exec(line);
    if (!m) continue;
    const vals = {};
    for (const [, k, v] of m[1].matchAll(/([A-Z]+):\s*(-?\d+)/g)) vals[k] = Number(v);
    if (Object.keys(vals).length) snaps.push(vals);
  }
  if (snaps.length < 2) return null;
  const [prev, cur] = snaps.slice(-2);
  const keys = Object.keys(CHANGELOG_KEYS).filter((k) => k in cur && prev[k] !== cur[k]);
  const parts = keys.filter((k) => k !== "T").map((k) => CHANGELOG_KEYS[k]);
  return { changed: parts.length ? parts : keys.includes("T") ? ["total"] : [] };
}

/** Build the on-air result object for one frame, walking up the graph. */
export function buildResult(model, frameId, names) {
  const C = (n) => model[n] || {};
  const frame = C("Frames")[frameId];
  if (!frame) return null;
  const perf = C("Performances")[frame.PerformanceID] || {};
  const group = C("Groups")[perf.GroupID] || {};
  const stage = C("Stages")[group.StageID] || {};
  const comp = C("Competitions")[stage.CompetitionID] || {};
  const athletes = (perf.Athletes || []).map((id) => C("Athletes")[id]).filter(Boolean);
  const routineIndex = (perf.Frames || []).indexOf(Number(frameId));
  const ev = model.Event || {};
  return {
    frameId: Number(frameId),
    stageId: stage.ID,
    competitionId: comp.ID,
    eventTitle: ev.Title || "",
    competition: competitionTitle(comp, names),
    discipline: DISCIPLINES[comp.Discipline] || "",
    stage: STAGE_KINDS[stage.Kind] ?? "",
    routine: routineIndex >= 0 ? routineIndex + 1 : null,
    routines: stage.PerfomanceFramesLimit || null, // sic: API spelling
    names: athletes.map((a) => ({ given: a.GivenName || "", surname: a.Surname || "" })),
    representing: [...new Set(athletes.map((a) => (a.Representing || "").trim()).filter(Boolean))],
    rank: perf.Ranked === false ? null : perf.Rank_G || null,
    stageTotal: perf.MarkTTT_G != null ? perf.MarkTTT_G / 1000 : null,
    publishedAt: frame.LastPublishTime_G || "",
    correction: parseCorrection(frame.ChangeLog),
    ...decodeScores(frame, ev.RulesCode, stage),
  };
}

// ------------------------------------------------------------------ stage tables

/** All stages, for pickers: [{id, competition, stage, discipline, label}] in event order. */
export function listStages(model, names) {
  const out = [];
  const comps = model.Competitions || {};
  const order = (model.Event?.Competitions || Object.keys(comps)).map(String);
  for (const cid of order) {
    const c = comps[cid];
    if (!c) continue;
    for (const sid of c.Stages || []) {
      const st = (model.Stages || {})[sid];
      if (!st) continue;
      const stage = STAGE_KINDS[st.Kind] ?? `Stage ${sid}`;
      const title = competitionTitle(c, names);
      out.push({ id: st.ID, competitionId: c.ID, sporttechTitle: c.Title || "", competition: title, stage,
                 discipline: DISCIPLINES[c.Discipline] || "", label: `${sid}: ${title} · ${stage}` });
    }
  }
  return out;
}

/**
 * Current standings of a stage. Only performances with at least one published
 * (or failed) routine are listed, sorted by sporttech's own rank.
 */
export function buildStageTable(model, stageId, names) {
  const C = (n) => model[n] || {};
  const stage = C("Stages")[stageId];
  if (!stage) return null;
  const comp = C("Competitions")[stage.CompetitionID] || {};
  const ev = model.Event || {};
  const limit = stage.PerfomanceFramesLimit || 1;
  const rows = [];
  let latest = null;
  for (const gid of stage.Groups || []) {
    for (const pid of (C("Groups")[gid] || {}).Performances || []) {
      const perf = C("Performances")[pid];
      if (!perf) continue;
      const frames = (perf.Frames || []).slice(0, limit).map((fid) => C("Frames")[fid]);
      const done = frames.filter((f) => f && (f.State === FRAME_PUBLISHED || f.State === FRAME_FAILED));
      if (!done.length) continue;
      const athletes = (perf.Athletes || []).map((id) => C("Athletes")[id]).filter(Boolean);
      const routines = frames.map((f) => {
        if (!f || (f.State !== FRAME_PUBLISHED && f.State !== FRAME_FAILED)) return null;
        return decodeScores(f, ev.RulesCode, stage);
      });
      const stamp = done.map((f) => f.LastPublishTime_G || "").sort().pop();
      const row = {
        performanceId: perf.ID,
        rank: perf.Ranked === false ? null : perf.Rank_G || null,
        ranked: perf.Ranked !== false,
        names: athletes.map((a) => ({ given: a.GivenName || "", surname: a.Surname || "" })),
        representing: [...new Set(athletes.map((a) => (a.Representing || "").trim()).filter(Boolean))],
        routines,
        total: (perf.MarkTTT_G || 0) / 1000,
        publishedAt: stamp,
      };
      rows.push(row);
      if (!latest || stamp > latest.publishedAt) latest = row;
    }
  }
  rows.sort((a, b) => (a.ranked !== b.ranked ? (a.ranked ? -1 : 1) : (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.total - a.total));
  return {
    stageId: stage.ID,
    eventTitle: ev.Title || "",
    competition: competitionTitle(comp, names),
    discipline: DISCIPLINES[comp.Discipline] || "",
    stage: STAGE_KINDS[stage.Kind] ?? "",
    routineCount: limit,
    inProgress: !!stage.InProgress_G,
    finished: stage.FinishedFrames_G != null && stage.FinishedFrames_G === stage.TotalFrames_G,
    latestPerformanceId: latest?.performanceId ?? null,
    rows,
  };
}

// ------------------------------------------------------------------ live feed

/**
 * new LiveResults({ eventId | ovsUrl, stageIds, competitionIds, transport, pollSeconds, onResult, onStatus })
 *   onResult(result, { isNew }) — isNew=false for the latest result found in the first snapshot
 */
export class LiveResults {
  constructor(opts) {
    this.opts = opts;
    this.model = {};
    this.published = new Map(); // frameId -> publish stamp
    this.latest = null;
    this._queue = Promise.resolve();
    this._chunks = new Map();
    this._baseline = true;
    this._stopped = false;
    this._retryDelay = 0;
    this.status = { state: "idle", detail: "" };
  }

  get url() {
    const base = resolveOvsBase(this.opts);
    return base ? `${base}/api/event?${FETCH_FLAGS}` : null;
  }

  start() {
    log(`version ${VERSION}, transport ${this.opts.transport || "sse"} (EventSource), gzip ${typeof DecompressionStream !== "undefined" ? "supported" : "not supported"}`);
    if (!this.url) return this._status("error", "No sporttech event ID or OVS URL configured");
    if (this.opts.transport === "poll") this._startPolling();
    else if (typeof EventSource === "undefined") this._status("error", "This renderer has no EventSource (SSE) support – set Connection to poll");
    else this._startSse();
  }

  stop() {
    this._stopped = true;
    this.es?.close();
    clearInterval(this._diagTimer);
    clearTimeout(this._retryTimer);
    clearTimeout(this._pollTimer);
  }

  // --- SSE ---
  /** true once a full snapshot has been processed */
  get hasData() { return !!(this.model && this.model.Stages); }

  /** Resolves true when data is loaded, false after `ms`. */
  waitForData(ms = 10000) {
    if (this.hasData) return Promise.resolve(true);
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = () => (this.hasData ? resolve(true) : Date.now() - t0 > ms ? resolve(false) : setTimeout(tick, 200));
      tick();
    });
  }

  /**
   * Live stream via the browser's EventSource. Like sporttech's own adapter it
   * never falls back to polling: on any error it closes the stream and reconnects
   * (5 s, backing off to 30 s). sporttech sends a "data: {}" heartbeat every 10 s.
   */
  _startSse() {
    if (this._stopped) return;
    this.es?.close();
    clearTimeout(this._retryTimer);
    // Old Chromium builds (some CEF-based renderers) lack DecompressionStream: ask for plain JSON then.
    const gz = typeof DecompressionStream !== "undefined" && !this._plainJson ? "&accept-b64-gzip=true" : "";
    const url = `${this.url}${gz}&accept-sse-chunks=true`;
    const st = (this.stats = { events: 0, heartbeats: 0, updates: 0, decodeErrors: 0, lastEventAt: null });
    const es = (this.es = new EventSource(url));
    let opened = false;
    this._status("connecting", `SSE ${url}`);
    es.onopen = () => {
      opened = true;
      this._retryDelay = 0;
      this._fresh = true;                       // next message is a full snapshot
      this._status("connected", "SSE open, waiting for snapshot");
      clearInterval(this._diagTimer);
      this._diagTimer = setInterval(() => {
        if (this.hasData || this.es !== es) return clearInterval(this._diagTimer);
        log(`still no snapshot: ${st.events} events, ${st.updates} updates, ${st.heartbeats} heartbeats, ${st.decodeErrors} decode errors`);
      }, 15000);
    };
    es.onmessage = (ev) => this._onSseEvent({ event: "message", data: ev.data });
    es.addEventListener("chunk", (ev) => this._onSseEvent({ event: "chunk", data: ev.data }));
    es.onerror = () => {
      if (this.es !== es || this._stopped) return;
      es.close();                               // take over reconnecting from the browser
      clearInterval(this._diagTimer);
      this._retryDelay = Math.min(30000, this._retryDelay ? this._retryDelay * 2 : 5000);
      const why = opened
        ? "SSE connection lost"
        : "SSE could not connect (blocked by CORS, wrong URL or server error – check the OVS URL / proxy)";
      this._status(opened ? "reconnecting" : "error", `${why}; retrying in ${this._retryDelay / 1000} s – ${url}`);
      this._retryTimer = setTimeout(() => this._startSse(), this._retryDelay);
    };
  }

  _onSseEvent({ event, data }) {
    const st = this.stats;
    st.events++;
    if (st.events <= 3) log(`event #${st.events} "${event}", ${data.length} chars: ${data.slice(0, 40)}…`);
    st.lastEventAt = new Date().toISOString();
    if (event === "chunk") {
      const whole = this._assemble(data);
      if (whole != null) this._enqueue(whole);
    } else {
      this._enqueue(data);                      // "message" or any other name: treat as data
    }
  }

  _assemble(data) {
    const c = JSON.parse(data);
    let buf = this._chunks.get(c.chunkId);
    if (!buf) this._chunks.set(c.chunkId, (buf = { total: c.total || 0, parts: [] }));
    buf.total ||= c.total || 0;
    buf.parts[c.index || 0] = b64ToBytes(c.payload || "");
    if (!buf.total || buf.parts.filter(Boolean).length < buf.total) return null;
    this._chunks.delete(c.chunkId);
    const len = buf.parts.reduce((n, p) => n + p.length, 0);
    const all = new Uint8Array(len);
    let o = 0;
    for (const p of buf.parts) { all.set(p, o); o += p.length; }
    return new TextDecoder().decode(all);
  }

  _enqueue(raw) {
    // Decoding is async (gzip); keep messages in order.
    this._queue = this._queue.then(async () => {
      const big = raw.length > 10000, t0 = performance.now();
      if (big) log(`decoding ${raw.startsWith("BASE64/GZIP:") ? "BASE64/GZIP" : "JSON"} message, ${raw.length} chars…`);
      // A decode that never settles would block every later message: give up after 20 s.
      const text = await Promise.race([
        decodePayload(raw),
        new Promise((_, rej) => setTimeout(() => rej(new Error("decoding took longer than 20 s")), 20000)),
      ]);
      const update = JSON.parse(text);
      if (big) log(`decoded in ${Math.round(performance.now() - t0)} ms → ${text.length} chars JSON, keys: ${Object.keys(update).join(", ")}`);
      if (!update || !Object.keys(update).length) { if (this.stats) this.stats.heartbeats++; return; }
      if (this.stats) this.stats.updates++;
      if (this._fresh) { this.model = {}; this._fresh = false; }
      applyUpdate(this.model, update);
      if (this.status.state !== "live" && this.hasData) this._status("live", "SSE receiving data");
      this._scan();
      this.opts.onModel?.(this.model);
    }).catch((err) => {
      if (this.stats) this.stats.decodeErrors++;
      console.error("[sporttech] cannot decode message", err, String(raw).slice(0, 200));
      this._status("error", `cannot decode SSE message: ${err} – starts with: ${String(raw).slice(0, 60)}`);
      if (String(raw).startsWith("BASE64/GZIP:") && !this._plainJson && this.opts.transport !== "poll") {
        // gzip decoding fails in this renderer: reconnect and ask sporttech for plain JSON instead
        this._plainJson = true;
        this._status("reconnecting", "BASE64/GZIP decoding failed – reconnecting with plain JSON");
        this._startSse();
      }
    });
  }

  // --- polling ---
  async _startPolling() {
    this._polling = true;
    const every = Math.max(1, Number(this.opts.pollSeconds) || 3) * 1000;
    const tick = async () => {
      if (this._stopped) return;
      try {
        const r = await fetch(this.url, { cache: "no-cache", headers: { Accept: "application/json" } });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 120)}`);
        this.model = await r.json();
        this._scan();
        this.opts.onModel?.(this.model);
        this._status("live", "polling");
      } catch (err) {
        // fetch() rejects with a bare TypeError on CORS blocks and network errors
        const hint = err instanceof TypeError ? " (blocked by CORS, or server unreachable – check the OVS URL / proxy)" : "";
        this._status("error", `${err.message || err}${hint} – ${this.url}`);
      }
      this._pollTimer = setTimeout(tick, every);
    };
    tick();
  }

  // --- detect newly published routines ---
  _matches(r) {
    const ids = (s) => String(s || "").split(/[\s,;]+/).filter(Boolean).map(Number);
    const st = ids(this.opts.stageIds), co = ids(this.opts.competitionIds);
    return (!st.length || st.includes(r.stageId)) && (!co.length || co.includes(r.competitionId));
  }

  _scan() {
    const frames = this.model.Frames || {};
    const fresh = [];
    let newestOverall = null;
    for (const [id, f] of Object.entries(frames)) {
      if (f.State !== FRAME_PUBLISHED && f.State !== FRAME_FAILED) continue;
      if (f.State === FRAME_FAILED && !f.LastPublishTime_G) continue;
      const stamp = `${f.LastPublishTime_G}|${f.MarkTTT_G}|${f.State}`;
      const r = buildResult(this.model, id, this.opts.competitionNames);
      if (!r || !this._matches(r)) continue;
      if (!newestOverall || r.publishedAt > newestOverall.publishedAt) newestOverall = r;
      if (this.published.get(id) !== stamp) {
        this.published.set(id, stamp);
        fresh.push(r);
      }
    }
    if (this._baseline) {                       // first data: remember, don't announce
      this._baseline = false;
      if (newestOverall) { this.latest = newestOverall; this.opts.onResult?.(newestOverall, { isNew: false }); }
      return;
    }
    if (!fresh.length) {
      // Rank/score of the current result may still have changed — refresh silently.
      if (this.latest) {
        const again = buildResult(this.model, this.latest.frameId, this.opts.competitionNames);
        if (again && JSON.stringify(again) !== JSON.stringify(this.latest)) {
          this.latest = again;
          this.opts.onRefresh?.(again);
        }
      }
      return;
    }
    fresh.sort((a, b) => (a.publishedAt < b.publishedAt ? -1 : 1));
    this.latest = fresh[fresh.length - 1];
    this.opts.onResult?.(this.latest, { isNew: true });
  }

  _status(state, detail) {
    this.status = { state, detail, at: new Date().toISOString() };
    this.opts.onStatus?.(state, detail);
  }
}
