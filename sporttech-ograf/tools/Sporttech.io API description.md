# sporttech.io API – protocol description

Nov 20, 2026 · @Jens

## Overview

sporttech.io is a scoring platform for gymnastics sports (trampoline, synchro, double mini trampoline, tumbling and others). It exposes an unofficial JSON REST API in two layers; there is no published documentation, so everything here was derived from Sporttech's own open-source code, a community analysis of real responses, and testing against live events.

| Layer | Base URL | Purpose | Auth |
| --- | --- | --- | --- |
| Portal | `https://sporttech.io/api/` | Event directory, organizations, countries | None (read-only) |
| OVS (one per event) | `https://sporttech.io/events/<event-uuid>/ovs/api/` | The event's full data graph: snapshot, live stream, writes | Reads: none. Writes: token |

- An event is identified by a UUID, e.g. `0aaa0cc5-bc38-4ce6-6dd0-eff5a170a7ed`. It appears in every public sporttech URL of that event.
- A local or packaged OVS server (J3 OVS, e.g. `http://192.168.1.10:48145`) serves the same OVS API at its root instead of under `/events/<uuid>/ovs`. Treat the OVS base URL as configurable.
- The API can change without notice. Keep request rates low (about 1 request per second for the portal) and prefer the live stream over repeated snapshots.
- The event's master OVS (the local server at the venue) describes itself at `GET <ovs>/api/ai`: constants, writable fields, fetch flags, auth. The online OVS on sporttech.io is a read-only replica: there `/api/ai` answers 404 or an error saying it is only available on the master. Where this document and a master's `/api/ai` disagree, `/api/ai` wins.

## Portal API

The portal answers four read-only GET requests, all under `https://sporttech.io/api/`. Responses are JSON objects whose collections are maps keyed by ID, not arrays.

| Request | Returns | Notes |
| --- | --- | --- |
| `GET /api/events/?fetch_organizations=true&year=` | `{"event": {<uuid>: {...}}, "organization": {<uuid>: {...}}}` | `year=` empty = all years (about 3 MB); `year=2026` = one year. Lists only events flagged `highlight: true` |
| `GET /api/events/<event-uuid>?fetch_organizations=true` | One event plus its organizations | Also works for unlisted events |
| `GET /api/organizations/<org-uuid>?fetch_events=true` | The organization plus all its events, including unlisted ones | Events in this response carry no `organizations` field. `/api/organizations/` without an ID answers 405 |
| `GET /api/countries/` | `{"country": {<numeric id>: {"alpha3", "ioc", "en_name", ...}}}` | IDs are ISO 3166 numeric (276 = Germany) |

Useful event fields: `title`, `sport` (e.g. `"Trampoline"`), dates, `highlight`, `created_by`, and `organizations: [{organization_id, participation}]`. The host is the entry with `participation: "host"`; fall back to `created_by` when `organizations` is missing. Organizations carry `en_name` and `country_id`.

Public result pages, handy for linking: `https://sporttech.io/events/<uuid>/ovs/stages/<stage-id>/results` (siblings: `/startlist`, `/stages/<id>`).

## OVS snapshot API

`GET <ovs>/api/event` with `fetch_*` flags returns the whole event graph in one JSON document. Without flags you get only the `Event` object; each flag adds one level.

```
GET https://sporttech.io/events/<uuid>/ovs/api/event?fetch_event_competitions=true&fetch_competition_stages=true&fetch_stage_groups=true&fetch_group_performances=true&fetch_performance_frames=true&fetch_performance_athletes=true
Accept: application/json
```

| Flag | Adds |
| --- | --- |
| `fetch_event_competitions` | `Competitions` |
| `fetch_competition_stages` | `Stages` |
| `fetch_stage_groups` | `Groups` |
| `fetch_group_performances` | `Performances` |
| `fetch_performance_frames` | `Frames` (one per routine, holds the scores) |
| `fetch_performance_athletes` | `Athletes` |
| `fetch_panels` | `Panels` (judge panels; not needed for results) |

Response shape:

```json
{
  "Event":        { "UUID": "...", "Title": "...", "RulesCode": "TRA.FIG.2022.2025-01-01", "Competitions": [0, 1] },
  "Competitions": { "0": { "ID": 0, ... } },
  "Stages":       { "0": { "ID": 0, ... } },
  "Groups":       { ... },
  "Performances": { ... },
  "Frames":       { ... },
  "Athletes":     { ... }
}
```

- Every collection is a map keyed by the stringified integer ID. References between objects are integers (`"Stages": [3, 4]`), so look them up with `String(id)`.
- Serialization is sparse: a field can be missing from an object. Treat every field as optional, including numbers that are usually 0.
- Objects can contain an `"invalidated": [...]` list. In a snapshot, ignore it; in live updates it means "delete these fields" (see Live updates).
- A real event snapshot is several MB of JSON. Don't poll it: use the live stream.

Other read endpoints:

| Request | Returns |
| --- | --- |
| `GET <ovs>/api/<collection>/<id>` with optional `fetch_*` flags | One entity, e.g. `/api/competitions/26?fetch_competition_stages=true` |
| `GET <ovs>/api/event/export` | Flat CSV, one row per routine |
| `GET <ovs>/api/ai` | Machine-readable self-description. Master OVS only; not available on sporttech.io |

## Data model

An event is a five-level tree; the scores sit in Frames at the bottom. Each arrow below is one-to-many, stored as an ID list on the parent and a back-reference (`CompetitionID`, `StageID`, `GroupID`, `PerformanceID`) on the child.

![OVS data model · each arrow is one-to-many](datamodel.png)

Walk down by the parent's ID lists to keep sporttech's order. A performance's `Frames` list is in routine order; only the first `Stage.PerfomanceFramesLimit` frames count (the field name really is misspelled).

Key fields beyond the diagram:

| Object | Field | Meaning |
| --- | --- | --- |
| Event | `RulesCode` | e.g. `TRA.FIG.2022.2025-01-01`; the third part (`2022`) is the rules subtype used in score decoding |
| Competition | `Discipline` | Number, see constants below |
| Stage | `Kind` | Number, see constants below; stages have no title of their own |
| Stage | `CalcOptions` | List of numbers; 3, 16 or 17 change the E scale (Score decoding) |
| Stage | `InProgress_G`, `FinishedFrames_G`, `TotalFrames_G` | Live progress of the stage |
| Performance | `Rank_G`, `MarkTTT_G` | Stage rank and stage total (total / 1000) |
| Performance | `Ranked` | `false` for guests / out-of-competition entries |
| Athlete | `Bib` | Start number |
| Frame | `Discipline_G` | Discipline of this routine (same numbers as `Competition.Discipline`) |
| Frame | `LastPublishTime_G` | ISO timestamp of the last publish; changes on every (re)publish |

Fields ending in `_G` are computed by the server.

Constants of the trampoline app (other sports use other numbers; a master OVS's `/api/ai` has the authoritative list):

| `Competition.Discipline` | Meaning |
| --- | --- |
| 0 | TRA, individual trampoline |
| 1 | SYN, synchronised trampoline |
| 2 | DMT, double mini trampoline |
| 3 | TUM, tumbling |
| 4 | Team |

| `Stage.Kind` | Meaning |
| --- | --- |
| 0 | Qualification |
| 1 | Quarter-final |
| 2 | Semi-final |
| 3 | Final |
| 4 | Team semi-final |
| 5 | Team final |
| 6 | Qualification 2 |
| 7 | Final 2 |
| 8 | Final 1 |

| `Frame.State` | Meaning |
| --- | --- |
| 0 | Not started |
| 1 | Started (athlete performing) |
| 2 | Finished, judges scoring |
| 3 | Published: the only state whose scores may be shown |
| 4 | Failed: see `SubState` |
| 5 | Editing: a published score is being corrected |

| `Frame.SubState` (with State 4) | Meaning |
| --- | --- |
| 1 | DNS |
| 2 | BLOCKED |
| 3 | FSF |
| 4 | DNF |
| 5 | DSQ |
| 6 | DQB |
| 7 | DNC |

## Score decoding

All scores are fixed-point integers with field-specific divisors. Decode them per frame, using the frame's `Discipline_G`, the event's `RulesCode` and the stage's `CalcOptions`. Show scores only for frames with `State == 3`.

| Part | Field | Decoding | Label |
| --- | --- | --- | --- |
| Total | `MarkTTT_G` | / 1000 | Total |
| Difficulty | `DifficultyT_G` | / 10; `-1` = not set | D |
| Execution | `ETotalT_G` | see below | E |
| Time of flight (TRA) | `TimeTMS_G` | / 1000; `0` = not measured | ToF |
| Synchronisation (SYN) | `TimeTMS_G` | 2 × value / 100 | Syn |
| Horizontal displacement | `Displacement_G` | / 100; `0` = not measured | HD |
| Bonus | `BonusT` | / 10 | Bonus |
| Penalty | `PenaltyT` + `DPenaltyT` | / 10 | Pen |

Execution (E):

- Synchro: `ETotalT_G / 1000`.
- Everything else: take `ETotalT_G`, multiply by 3 unless the rules subtype (third part of `RulesCode`, e.g. `2022` in `TRA.FIG.2022.2025-01-01`) is `2017` or `2022`, then divide by 1000 if `Stage.CalcOptions` contains 3, 16 or 17 (averaging modes), otherwise by 10.

Check: the decoded parts satisfy this on every published frame we tested (two real events, every discipline):

```latex
\text{Total} = D + E + T + H + \text{Bonus} - \text{Penalty}
```

Per discipline:

- TRA: D, E, ToF, HD.
- SYN: D, E, Syn, HD. The "time" field holds the synchronisation score here.
- DMT and TUM: D and E (plus bonus/penalty). `TimeTMS_G` and `Displacement_G` are absent or 0, so leave those columns out.

Stage results: `Performance.Rank_G` is the rank and `Performance.MarkTTT_G / 1000` the stage total, both computed by sporttech according to the stage's rules (e.g. best routine or sum). Use them rather than recomputing. Sort ranked performances by `Rank_G`; drop performances with `Ranked: false` from rankings. A performance with no published or failed frame hasn't competed yet.

Failed routines: `State == 4` with `SubState` gives the IRM code (DNS, DNF, …). Show the code instead of scores.

Ignore `Mark17TTT_G` and `RankingKeys_G` unless you know their meaning; they're server internals (an alternative total and the tie-break keys).

## Corrections

A corrected score is a frame that is published a second time; compare the last two publish lines of its `ChangeLog` to see what changed. The correction message itself does not reliably contain the changed fields.

The sequence on the stream:

1. `State` goes to 5 (Editing). The changed score fields (e.g. `DifficultyT_G`) may arrive in this or later updates.
2. On publish, an update sets `State: 3`, a new `LastPublishTime_G`, the new `MarkTTT_G` and the extended `ChangeLog`, often without the component fields that changed.

`Frame.ChangeLog` is a newline-separated text log, present in snapshots and in updates. Every publish adds a line with the raw values:

```
2026-11-20 15:03:15: Publish
2026-11-20 15:03:15: (e13360) T: 45050, E: 120, D: 108, DISP: 850, TMS: 13750, B: 0, P: 0
2026-11-20 16:11:59: Edit
2026-11-20 16:12:27: Publish
2026-11-20 16:12:27: (e17673) T: 44850, E: 120, D: 106, DISP: 850, TMS: 13750, B: 0, P: 0
```

| Log key | Field | Same raw units as |
| --- | --- | --- |
| `T` | Total | `MarkTTT_G` |
| `E` | Execution | `ETotalT_G` |
| `D` | Difficulty | `DifficultyT_G` |
| `DISP` | HD | `Displacement_G` |
| `TMS` | ToF / Syn | `TimeTMS_G` |
| `B` | Bonus | `BonusT` |
| `P` | Penalty | penalty |

Algorithm: collect the lines matching `\(e\d+\)` and parse their `KEY: value` pairs. Two or more such lines = the routine was corrected. Compare the last two; the keys whose values differ are what changed (in the example, `D` 108 → 106, so D went from 10.8 to 10.6 and the total from 45.05 to 44.85). This also works for routines corrected before your application connected.

## Live updates (SSE)

The snapshot URL doubles as a Server-Sent-Events stream: the first message is the full snapshot, then patches follow as scores change, plus a heartbeat every 10 seconds. One open stream replaces all polling.

```
GET https://sporttech.io/events/<uuid>/ovs/api/event?<the fetch_* flags>&accept-b64-gzip=true&accept-sse-chunks=true
Accept: text/event-stream
```

| Option | Effect |
| --- | --- |
| `accept-b64-gzip=true` | Message data may be `BASE64/GZIP:<base64 of gzip-compressed JSON>`; much smaller for the snapshot (about 290 KB instead of several MB) |
| `accept-sse-chunks=true` | The server may split large messages into `chunk` events (below) |

What arrives:

| SSE event | `data` | Meaning |
| --- | --- | --- |
| default (`message`), first after connecting | JSON, or `BASE64/GZIP:…` | Full snapshot. Discard any model you hold and start from this |
| default (`message`) | JSON, or `BASE64/GZIP:…` | A patch to merge into the model |
| default (`message`), `{}` | `{}` | Heartbeat, about every 10 s. Ignore |
| `chunk` | `{"chunkId": "…", "total": 3, "index": 0, "payload": "<base64>"}` | Part of a large message: base64-decode each payload, join the bytes in `index` order once all `total` parts are in, decode as UTF-8, then handle the result like a `message` (it can itself start with `BASE64/GZIP:`) |

Support both forms: in tests the 290 KB snapshot arrived as one plain `data:` line despite `accept-sse-chunks`.

Decoding `BASE64/GZIP:` in a browser:

```js
async function decodePayload(text) {
  const P = "BASE64/GZIP:";
  if (!text.startsWith(P)) return text;
  const bytes = Uint8Array.from(atob(text.slice(P.length)), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();   // then JSON.parse
}
```

Decoding is asynchronous: process messages strictly in arrival order (a promise queue), or a later patch can land before the snapshot. Without `DecompressionStream` (very old Chromium), leave out `accept-b64-gzip` and receive plain JSON.

Merging a patch into the model (port of Sporttech's own adapter):

1. For each top-level collection in the patch whose value has `"deleted": [ids]`, remove those IDs from the model's collection.
2. Merge the patch into the model recursively. In each object, first delete the field names listed in `"invalidated": [...]`, then: objects merge key by key, arrays and scalars replace. Never copy `deleted` or `invalidated` into the model.

```json
{"Frames": {"33": {"State": 3, "MarkTTT_G": 44850, "invalidated": ["TimeTMS"]}, "deleted": [12]}}
```

This sets two fields on frame 33, removes its `TimeTMS` field and deletes frame 12. Patches usually carry only changed fields, and computed values elsewhere (ranks in `Performances`, stage progress in `Stages`) arrive in the same or following patches.

Detecting new results: remember a stamp per frame (`LastPublishTime_G` + `MarkTTT_G` + `State`) for every frame in State 3 or 4. After each merge, frames whose stamp is new or changed are new results; a changed stamp on a known frame is a correction. Record the stamps from the first snapshot without announcing them.

Reconnecting: on any stream error, close it and reconnect after 5 s, doubling up to 30 s while it keeps failing. The next first message is again a full snapshot. Never fall back to polling the snapshot: that downloads the whole event every few seconds. Because heartbeats arrive every 10 s, a stream silent for well over that (say 60 s) can be treated as dead; a stream without score changes is normal.

In a browser, `EventSource` works: handle `onmessage` plus `addEventListener("chunk", …)`, and do your own reconnect in `onerror` (a CORS or HTTP error closes an `EventSource` for good). Outside a browser, any SSE client or a streaming HTTP request with a line parser works.

## Writes and authentication

Reading published results needs no authentication. Writing needs a token sent as `Authorization: token <uuid>`. This part comes from Sporttech's AI-skills recipes and has not been tested against a live server here, and the recipes work against a master OVS. On sporttech.io the online OVS is a read-only replica (its `/api/ai` refuses with "master only"), so writes most likely need the event's master OVS too. Confirm details with the master's `GET <ovs>/api/ai` (its `auth`, `actions`, `fieldDocs` and `fieldFormats` sections).

| Action | Request | Result |
| --- | --- | --- |
| Log in | `POST <ovs>/api/access_tokens/` with the organizing-committee password in a JSON body | `201`, empty body; the token is the last path segment of the `Location` header. The body schema is not published (`{"Password": "…"}` is a guess): check the master's `/api/ai` |
| Create | `POST <ovs>/api/<collection>/` with a JSON object of fields | The new numeric ID is the last segment of the `Location` header |
| Update | `PATCH <ovs>/api/<collection>/<id>` with only the changed fields | `2xx` |
| Delete | `DELETE <ovs>/api/<collection>/<id>` | `2xx` |

Collections include `competitions`, `stages`, `groups`, `performances`, `athletes` and `sessions`. Field names are the same as in the snapshot (e.g. `Discipline`, `Title`, `PerfomanceFramesLimit`). Writes appear on the live stream like any other change.

## Errors, CORS and proxies

sporttech.io sends no CORS headers, so browser code on another origin needs a relay; any relay must stream `text/event-stream` uncompressed and unbuffered.

Errors come back as plain text, not JSON:

| Status | Example body | Meaning |
| --- | --- | --- |
| 400 | `Invalid event ID: Invalid UUID string` | Malformed event UUID |
| 405 | (empty) | Method or path not supported, e.g. `/api/organizations/` without an ID |
| 500 | `Failed to dial OVS: …` | The event's OVS is offline or archived; also happens temporarily |

CORS: responses carry no `Access-Control-Allow-Origin` (checked with `curl -H "Origin: …"`). Server-side code and desktop apps are unaffected. A browser page on another origin gets its requests blocked, and an `EventSource` fails silently or closes for good. Fix: a reverse proxy that adds `Access-Control-Allow-Origin` and points at `https://sporttech.io`.

The compression pitfall: if a proxy or CDN in front of your relay compresses responses (gzip or brotli), it buffers the stream. The browser then receives most of the snapshot but never its last bytes, the event never completes, and later heartbeats never arrive. `curl` without `--compressed` still looks fine, because only browsers ask for compression. Signs: the byte count stops growing and zero events are dispatched.

For the relay's SSE responses:

- send `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`
- exclude `text/event-stream` from compression (nginx `gzip off` / `brotli off` for that location; Traefik `compress.excludedContentTypes`; Caddy `encode` without that type)
- turn off response buffering and allow long-lived connections

nginx example:

```
location /events/ {
    proxy_pass https://sporttech.io;
    proxy_set_header Host sporttech.io;
    proxy_ssl_server_name on;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    gzip off;
    proxy_read_timeout 1h;
    add_header Access-Control-Allow-Origin * always;
    add_header Cache-Control "no-cache, no-transform" always;
}
```

Test a relay the way a browser uses it: `curl -sN --compressed -H 'Accept: text/event-stream' '<relay URL>'` must print the snapshot line and then `data: {}` every 10 s.

## Implementation checklist

A client that gets these right works with real events:

- [ ] OVS base URL is configurable (sporttech.io path, local OVS, or a relay)
- [ ] Collections handled as maps keyed by string IDs; every field optional
- [ ] Live data via one SSE stream with `accept-b64-gzip` and `accept-sse-chunks`; both `message` and `chunk` events handled; `BASE64/GZIP:` decoded
- [ ] Messages processed strictly in order; model reset on the first message after every (re)connect
- [ ] Merge handles `deleted` and `invalidated`; arrays replaced, objects merged
- [ ] Heartbeats (`{}`) ignored, not treated as data or as silence
- [ ] Reconnect with back-off (5 s → 30 s); no fallback to polling the snapshot
- [ ] Scores shown only for `State == 3`; IRM codes for `State == 4`
- [ ] Score decoding per the table, including the synchro and rules-subtype rules; the total check passes
- [ ] Labels per discipline (ToF vs Syn; no ToF/HD for DMT and tumbling)
- [ ] Ranks and stage totals taken from `Rank_G` and `Performance.MarkTTT_G`, not recomputed; `Ranked: false` excluded
- [ ] Only the first `PerfomanceFramesLimit` frames of a performance counted
- [ ] Corrections detected from the last two `ChangeLog` publish lines
- [ ] Stage names from `Stage.Kind`; competition titles as given (they can be long and are worth making overridable)
- [ ] Error bodies read as text
- [ ] Browser clients: a relay with CORS headers, no compression, no buffering for `text/event-stream`
- [ ] Request rate kept low; constants for unfamiliar sports checked against a master OVS's `/api/ai` (not available on sporttech.io)

## Sources

- [sporttech/sporttechio-ovs-api-ext](https://github.com/sporttech/sporttechio-ovs-api-ext): Sporttech's OVS adapter; SSE options, chunk reassembly, merge rules, reconnect behaviour
- [sporttech/sporttech.io-ovs-ai-skills](https://github.com/sporttech/sporttech.io-ovs-ai-skills): Sporttech's recipes for AI agents; write API, access tokens, `/api/ai`
- [Wertungssuche-Sporttech, DATENSTRUKTUR.md](https://github.com/thebestjonkai/Wertungssuche-Sporttech/blob/main/DATENSTRUKTUR.md): community analysis of real responses; portal endpoints, field meanings, score scaling
- Observations from building and running a live results graphic against real events in November 2026: heartbeat interval, snapshot size, `ChangeLog` corrections, missing CORS headers, the compression pitfall
