# Vitals MCP

Your pulse, breathing rate, HRV, blinks and expressions, read from your webcam by the [Presage SmartSpectra SDK](https://smartspectra.presagetech.com/docs), as MCP tools for Claude Code and any other MCP client. The server computes every count, mean, trend and comparison, so the agent quotes numbers instead of working them out.

Everyday wellness readings for the person at the keyboard, with their consent. Not a medical device; makes no health or medical claims.

#### Tools

| Tool | What it does |
| --- | --- |
| `vitals_start` | Asks for consent, then turns the camera on for `minutes` (max 60); it turns itself off after that. |
| `vitals_stop` | Turns the camera off. |
| `vitals_forget` | Deletes every reading and mark held in memory. |
| `vitals_now` | Latest value of each signal, its age and SDK confidence, and the SDK positioning hint ("Move up") when you are out of frame. |
| `vitals_stats` | Samples, mean, min, max, first, last, slope per minute, and an exact `count_where` for one signal over a window. Echoes the filter it applied. |
| `vitals_mark` | Names the current moment ("start review") for use as a window edge. |
| `vitals_compare` | The same statistics for two windows, and b − a, computed by the server. |

Signals: `pulse_bpm`, `breathing_bpm`, `hrv_rmssd_ms`, `hrv_sdnn_ms`, `hrv_mean_nn_ms`, `blinks`, `talking`, `smile`, `surprise`, `neutral`.

#### Run it

Needs Node 20.12+ on Linux x64/arm64 (glibc 2.35+), macOS Apple Silicon or Windows x64, a webcam, and a free API key from https://physiology.presagetech.com/auth/register.

```bash
git clone https://github.com/xbill9/vitals-mcp && cd vitals-mcp
npm install                                   # pulls the SDK's native runtimes, ~400 MB
echo "SMARTSPECTRA_API_KEY=..." > .env        # git ignores it
npm test                                      # stats unit tests + MCP end to end on the fake source
claude                                        # project .mcp.json registers the "vitals" server
```

Claude Code asks once to approve the project's `vitals` MCP server. The project settings also turn on a status line (`♥ 72 bpm · breath 14/min · HRV 41 ms · cam on`) and a `vitals-checkin` skill. Then ask: *"check in on me"*, or *"mark start, then tell me how my breathing changed once this refactor is done"*.

From another project or client: `claude mcp add vitals -- node /path/to/vitals-mcp/src/server.js`.

Other sources: `VITALS_SOURCE=fake` (synthetic signals, no camera, no key, labelled `fake` in every result), `VITALS_FILE=me.mp4` (a recorded video), `CAMERA=<id>` to pick a camera. `VITALS_PORT` moves the panel from 7342.

#### Consent and data

- The camera turns on only after the person agrees: in the MCP client's consent prompt (MCP elicitation) when the client supports it, otherwise with the **Allow camera** button on the local panel at http://127.0.0.1:7342/. The agent cannot press it.
- The camera turns off after the requested minutes (max 60), on `vitals_stop`, on the panel's Stop button, or when the server exits.
- Frames go from the camera to the SDK in this Node process and are never written to disk or sent to the page.
- Numbers are kept in memory for one hour at most, and deleted by `vitals_forget`, the panel's Forget button, or exit. Whatever the agent quotes becomes part of its conversation with its model provider.
- The panel listens on 127.0.0.1 only, rejects other Host headers, and its buttons need a per-run token that only the panel page can read.
- The SDK opens an authenticated session with Presage's servers using your API key. SDK telemetry is off (`enableTelemetry: false`); see Presage's [Telemetry & Privacy](https://smartspectra.presagetech.com/docs/telemetry-and-privacy).

#### Files

- `src/server.js`: MCP tools, consent, local panel and status line endpoint.
- `src/source.js`: SmartSpectra session (camera, file or fake) feeding the store.
- `src/store.js`: in-memory samples and all the arithmetic.
- `src/panel.html`: consent and live readings page.
- `.claude/`: status line, `vitals-checkin` skill.
- `scripts/live-check.mjs`: live end-to-end check over MCP on the real camera.

MIT licence for this repo's code. The SmartSpectra SDK has its own licence.
