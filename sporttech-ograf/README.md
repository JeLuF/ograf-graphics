# sporttech.io live result lower third (EBU OGraf v1)

Version 1.0.13. Changes in 1.0.13: corrected scores show an inverted "Correction" box under the total, and the changed value pulses three times. Changes in 1.0.12: table titles, sub-titles and names no longer cut off descenders (g, j, p, y). Changes in 1.0.11: score columns are labelled per discipline (trampoline: D, E, ToF, HD; synchro: D, E, Syn, HD), and empty ToF/Syn/HD columns are hidden in the full table (DMT and tumbling show D and E only); new setting for the compact table's distance from the screen edge. Changes in 1.0.10: colour settings reduced to foreground, background and accent; all other colours are derived from them. Changes in 1.0.9: with Auto show on, a lower third shown via `playAction` also fades out after the hold time. This matters for controllers that send play right after loading. Changes in 1.0.8: back to the browser's EventSource for the live stream (no polling; reconnect with back-off and console logging kept); `showTable` takes one `layout` option (`full`, `compact-left`, `compact-right`); wider club column in the full table; every colour is configurable. Changes in 1.0.7: step-by-step console log of the stream (`[sporttech] …`: version, first bytes, first events, decode time and result, a summary every 15 s until the snapshot arrives); a 20 s decode timeout; if BASE64/GZIP can't be decoded, the graphic reconnects and asks for plain JSON. Changes in 1.0.6: the live stream is read with the graphic's own SSE parser instead of the browser's EventSource. It accepts any event name, tolerates missing blank lines and CR/LF variants, and counts bytes, events, updates, heartbeats and decode errors (`getStatus().stream`, plus the preview status line). Changes in 1.0.5: a quiet stream (no scores being published) is no longer treated as dead and reconnected every 2 minutes. Changes in 1.0.4: SSE reconnects instead of falling back to polling; connection diagnostics (`getStatus()`, clearer `showTable` errors); competition name overrides.

An OGraf graphic that connects to a sporttech.io event and shows the latest published routine as a lower third, plus live score tables (full-screen or compact) on demand. It shows rank, athlete(s), club or nation, the D / E / T / H / penalty breakdown and the total, and adapts to TRA, synchro, DMT and tumbling. When the judges publish a new score, the lower third animates in by itself and hides again after the hold time. Operators can also play and stop it manually at any time.

![thumbnail](thumbnail.png)

## Files

| File | Purpose |
|---|---|
| `sporttech-result-l3rd.ograf.json` | OGraf manifest (validated against the official v1 JSON schema) |
| `graphic.mjs` | The Graphic web component (no dependencies; uses Web Animations) |
| `lib/sporttech-data.mjs` | sporttech OVS live connection (SSE with automatic reconnect; optional polling), update merging, score decoding, stage standings |
| `lib/tables.mjs` | Full and compact score table layers |
| `tools/dev-server.py` | Local test server: replays a saved event as if live, or proxies sporttech.io with CORS headers |
| `tools/preview.html` | Minimal renderer for testing load/play/stop/update in a browser |
| `tools/sample-event.json` | A real (trimmed) sporttech event, used by the mock server |

To use it, load the folder into any OGraf-compatible renderer or controller. The graphic is real-time only (`supportsNonRealTime: false`) because it shows live data.

## Settings (manifest schema)

- **sporttech event**: an event UUID or any sporttech.io event URL. This is the only required setting.
- **OVS URL override**: points the graphic at a local OVS server (`http://192.168.x.x:48145`) or at a proxy instead of sporttech.io.
- **Only stage IDs / competition IDs**: limit the graphic to one panel, for example TRA only while DMT runs in parallel. The IDs are the numbers in sporttech result URLs (`…/ovs/stages/<id>/results`).
- **Auto show** (default on) and **Hold time** (default 8 s; 0 keeps the result up until the operator stops it).
- **Show D/E/T/H** and **Show competition/stage line**.
- **Colours**: three settings.
  - **Foreground** sets the text. Secondary text, dividers, the table header band and row stripes are lighter or fainter versions of it.
  - **Background** (`#rrggbbaa`; the last two digits are the opacity) fills the panels and tables. The sub-line is a little more transparent, and the shadow is a darkened version of it.
  - **Accent** colours the rank box, total, accent bars, highlighted row, rank numbers in the full table and the LIVE badge. Text on the accent automatically uses the foreground or the background colour, whichever contrasts more.
  - An invalid value falls back to the default.
- **Connection**: `sse` (live push, the default and recommended setting) or `poll`, plus the poll interval. In SSE mode the graphic never switches to polling on its own: polling re-downloads the whole event every few seconds. Use `poll` only if SSE can't work in your setup.
- **Labels**: Total, Routine, Stage total, Pen. Set these for other languages.
- **Compact table: distance from screen edge**: the gap between the compact table and the left or right edge, in pixels at 1920×1080 (default 120). It scales with the output resolution.
- **Score columns** are labelled per discipline: trampoline D · E · ToF · HD, synchro D · E · Syn · HD. In the full table, ToF/Syn and HD are left out when no athlete in the stage has a value, which is the case for DMT and tumbling.
- **Competition name overrides** (last field): a table of `sporttech name or ID` → `display name` rows, for competitions whose sporttech titles don't look good on air. A row matches a competition's ID, or its exact sporttech title (case and extra spaces don't matter). Competitions without a matching row, or rows with an empty display name, keep the sporttech title. The override applies to the lower third, both tables and `getStages()`. Changes made through `updateAction` take effect immediately, without reconnecting. In the preview, **+ all competitions from event** adds one row per competition, ready to fill in.

How it behaves on air:
- The results already published when the graphic loads are not announced. `playAction` shows the latest of them.
- With Auto show on, every appearance of the lower third hides itself after the hold time, including one triggered by `playAction` (for example a controller that plays the graphic right after loading). With Auto show off, `playAction` shows the latest result and keeps it up until `stopAction`.
- If a new result arrives while the lower third is on air, the content swaps in place.
- A corrected (re-published) score counts as a new result. The lower third then shows an inverted box with the **Label: correction** text under the total (foreground colour as background, background colour as text), and the value that changed (D, E, ToF/Syn, HD, bonus or penalty, or the total if nothing else changed) grows to 120 % and back three times. Its cell doesn't resize. The graphic finds out what changed by comparing the last two publish lines in the frame's `ChangeLog`, so it works whichever fields the correction message carries, and also for routines corrected before the graphic was loaded.
- The custom action `showLatest` shows the latest result again, with the auto-hide timer.

## Score tables (custom actions)

`showTable` shows the current standings of a stage. While it's on air, it updates live as each score is published, and the athlete who scored last is highlighted.

| Payload field | Meaning |
|---|---|
| `stageId` | The stage to show: the number in `…/ovs/stages/<id>/results`. If empty, the stage of the latest result is used. |
| `layout` | `full`, `compact-left` or `compact-right`. `full`: a centred table. With 2+ routines it shows R1, R2 … and Total; for single-routine stages such as finals it shows D, E, T, H and Total. `compact-left` / `compact-right`: a narrow top-N list at that edge of the screen. The older `layout: "compact"` plus `side` still works. |
| `rows` | Rows per page (full, default 10) or rows shown (compact, default 8). |
| `pageSeconds` | Full only: pages through long tables every N seconds (default 8; 0 = first page only). When a new score comes in, the table jumps to that athlete's page. |
| `holdSeconds` | Hides the table automatically after N seconds (default 0 = stays until hidden). |

Example: `customAction({ id: "showTable", payload: { stageId: 29, layout: "compact-right" } })`

`hideTable` takes `{ layout: "all" | "full" | "compact" }`, and `stopAction` hides everything, including the lower third.

How the layers interact:
- The compact table can share the screen with the lower third.
- Showing the full table takes the lower third off air and pauses Auto show until the table is hidden.
- The full and compact tables never appear at the same time: showing one hides the other.
- Only athletes with at least one published routine are listed, ordered by sporttech's own rank. The compact table always includes the athlete who scored last, after a "•••" gap if they're outside the top rows.

Controllers can't fill a stage list from live data, so the graphic exposes `getStages()` (returning `[{id, competition, stage, label}]`) for tools. The preview page uses it for its stage picker.

## Troubleshooting the connection

- When `showTable` can't get data, it waits up to 10 s and then returns `503` with the connection state and URL, e.g. `Failed to fetch (blocked by CORS …)`.
- `getStatus()` returns `{ state, detail, hasData, url }`. Every state change is also logged to the renderer's console as `[sporttech-l3] <state>: <detail>`.
- In SSE mode, if the stream drops or can't connect, the graphic reconnects the stream the way sporttech's own adapter does: after 5 s, backing off to 30 s, with no polling. A quiet stream is normal, because sporttech only sends data when something changes, so silence never causes a reconnect. If the status keeps showing `error: SSE could not connect …`, the URL or proxy is wrong, or CORS blocks the request. For a proxy, make sure it doesn't buffer `text/event-stream` (nginx: `proxy_buffering off`).
- sporttech.io sends no CORS headers. In renderers that enforce CORS, set the OVS URL override to a CORS proxy (see above).

Reading the stream counters (`getStatus().stream`, also shown in the preview):

| What you see | Meaning |
|---|---|
| `bytes` grows, `events` stays 0 | Data arrives but contains no SSE events; send the start of the raw stream |
| `events` grows, `decodeErrors` grows | Messages arrive but can't be decoded; the status shows how the bad message starts |
| `updates` ≥ 1 and `hasData: true` | Working. `heartbeats` counts sporttech's empty `data: {}` keep-alive messages |

The mock server can emit different framings for testing: `--sse-style spec|crlf|single-newline`.

## Testing without a live event

```bash
python3 tools/dev-server.py --mock tools/sample-event.json
# open http://localhost:8787/tools/preview.html
# set "OVS URL override" to http://localhost:8787/mock/ovs, then click load()
```

The mock holds back the last 12 published routines and publishes one every 6 s (`--withhold`, `--interval`). It uses the same SSE format as a real OVS, including the gzip-compressed and chunked messages.

## Live events and CORS

When the graphic runs in a renderer, its page origin is usually not sporttech.io. If sporttech.io doesn't send CORS headers, the browser blocks the requests. I couldn't check this from my environment. If you see CORS errors in the renderer's console, run the bundled proxy next to the renderer:

```bash
python3 tools/dev-server.py --proxy https://sporttech.io
# OVS URL override: http://<proxy-host>:8787/events/<event-id>/ovs
```

The same proxy works in front of a local OVS server: `--proxy http://192.168.1.10:48145`. Sporttech's own [OVS API adapter](https://github.com/sporttech/sporttechio-ovs-api-ext) is an alternative relay. Reading published results needs no login.

## Notes

- Scores are decoded from sporttech's fixed-point integers, including the synchro scaling, non-FIG rule sets and the "−1 = not set" marker. On real data, the total always equals D + E + T + H + bonus − penalty.
- The stage names come from `Stage.Kind` (Qualification, Final, …), because stages have no titles in the API.
- The layout is designed at 1920×1080 and scales with container units to any resolution. It sits inside the 16:9 safe area at bottom-left.
- Tested in headless Chrome against the mock server with SSE and with polling: intro, outro, live swap, auto hide, and the TRA/SYN/DMT/TUM/DNS/FSF layouts. It hasn't been tested against a live sporttech.io event or in a specific playout product yet.
