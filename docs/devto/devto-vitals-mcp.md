---
title: "Vitals MCP: Your Coding Agent Can Check Your Pulse, With Your Consent"
published: false
description: "A Presage SmartSpectra SDK challenge entry. An MCP server reads pulse, breathing, HRV, blinks and expressions from the webcam, asks the person before the camera turns on, and computes every count and average itself so the agent quotes numbers instead of guessing them."
tags: devchallenge, presagechallenge, mcp, ai
cover_image: https://raw.githubusercontent.com/xbill9/vitals-mcp/main/docs/devto/devto-cover.91b71623.jpg
---

*This is a submission for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09)*

This article provides a step by step guide to Vitals MCP, an MCP server built on the Presage SmartSpectra SDK for Node.js. It gives Claude Code, or any other MCP client, live readings of the pulse, breathing rate, HRV, blinks and expressions of the person at the keyboard, read from the webcam with that person's consent.

https://github.com/xbill9/vitals-mcp

**Ask your coding agent "check in on me" and it answers with your own numbers.** Mark the start of a long refactor, and when it is done the agent can tell you how your breathing and pulse changed. The server computes every mean, count and trend, and the agent quotes them.

---

## What I Built

Coding agents sit beside a person for hours, and the person forgets to take a break. Vitals MCP gives the agent a way to look, on request and with permission: a SmartSpectra session on the local camera, behind seven MCP tools.

| Tool | What it does |
| :--- | :--- |
| `vitals_start` | Asks for consent, then turns the camera on for up to 60 minutes |
| `vitals_now` | Latest value of each signal, its age, the SDK confidence, and the SDK positioning hint |
| `vitals_stats` | Samples, mean, min, max, slope per minute and an exact `count_where` over a window |
| `vitals_mark` | Names a moment ("start review") to use as a window edge |
| `vitals_compare` | The same statistics for two windows, and the difference |
| `vitals_stop` | Turns the camera off |
| `vitals_forget` | Deletes every reading and mark |

Signals: `pulse_bpm`, `breathing_bpm`, `hrv_rmssd_ms`, `hrv_sdnn_ms`, `hrv_mean_nn_ms`, `blinks`, `talking`, `smile`, `surprise`, `neutral`.

The project also ships a Claude Code status line that shows the latest reading under the prompt, and a `vitals-checkin` skill that tells the agent how to run a check-in: ask first, wait for the readings to settle, quote the server's numbers, suggest at most one ordinary thing such as a short break, and turn the camera off.

---

## Demo

{% embed https://youtu.be/f3NIDE648Dc %}

The clip is 78 seconds of a Claude Code check-in on a live camera, with the terminal on the left and the local panel on the right. Claude Code shows the server's consent prompt, "Turn on the camera", and the panel switches from Camera off to Camera on with an auto-stop of 5 minutes once it is accepted. The panel's pulse, breathing and blink readings update live, Claude reports pulse 74 bpm at confidence 62 and leaves out a breathing figure of 7.8 per minute because its confidence of 43 is below the 45 Presage marks as stable, and the camera turns itself off at the end.

---

## Code

https://github.com/xbill9/vitals-mcp

MIT licence. Setup is in the README and below.

#### At this point you should have…

- Node 20.12 or later on Linux x64/arm64, macOS Apple Silicon or Windows x64
- A webcam, and a light in front of you
- A free SmartSpectra API key from https://physiology.presagetech.com/auth/register
- Claude Code, or any MCP client

#### Step 1 — Install and Test

```bash
git clone https://github.com/xbill9/vitals-mcp && cd vitals-mcp
npm install
echo "SMARTSPECTRA_API_KEY=your-key" > .env
npm test
```

```text
ℹ tests 11
ℹ pass 11
ℹ fail 0
```

The tests cover the statistics and drive the MCP server end to end on a synthetic source, so they need no camera and no key.

#### Step 2 — Register the Server

The repo's `.mcp.json` registers the server for Claude Code, so running `claude` in the project directory picks it up after one approval. From another project or client:

```bash
claude mcp add vitals -- node /path/to/vitals-mcp/src/server.js
```

`VITALS_SOURCE=fake` runs every tool on synthetic signals, labelled `fake` in each result, for trying it without a camera.

---

## How It Responds to Human Signals

#### Step 3 — Open the SmartSpectra Session

`src/source.js` opens one session for breathing, cardio and face metrics and stores each reading with its timestamp and SDK confidence:

```javascript
this.sdk = new S.SmartSpectraSDK({
  apiKey: this.apiKey,
  requestedMetrics: [...S.breathingMetrics, ...S.cardioMetrics, ...S.faceMetrics],
  enableTelemetry: false,
  logLevel: S.SmartSpectraLogLevel.kError,
});
this.sdk.on('metrics', (buf) => this.onMetrics(S.decodeMetrics(buf)));
this.sdk.on('validationStatus', (code, _ts, hint) => { this.readiness = { code, ok: code === 0, hint }; });
this.sdk.useCamera(S.CameraSelection.default);
this.sdk.start();
```

The `validationStatus` hint goes straight into `vitals_now`, so when the person is out of frame the agent can pass on the SDK's own instruction. From the live run:

```text
02:06:08 now No face found. {} blinks60 0
02:06:18 now Place more of the chest in view. {"talking":"0"} blinks60 0
```

#### Step 4 — Ask Before the Camera Turns On

`vitals_start` never turns the camera on by itself. In an MCP client that supports elicitation it shows a consent prompt with the agent's stated reason. Otherwise it returns a link to a panel on `127.0.0.1:7342`, and the camera turns on only when the person presses **Allow camera** there. The agent has no way to press it: the button needs a per-run token that only the panel page can read.

```text
02:08:52 vitals_start -> {"started":false,"consent":"needed","ask_the_person":"Open http://127.0.0.1:7342/ and press Allow to turn on the camera for 10 min. Then call vitals_now."}
[vitals] camera on
02:11:48 camera on (Allow pressed)
```

The panel also shows the live readings, a **Stop camera** button and a **Forget readings** button.

#### Step 5 — Put the Arithmetic in the Server

Means, counts and trends are computed by the server, and the agent never sees raw samples. `vitals_stats` returns the computed result and echoes the filter it applied, so the agent's question can be checked against what was answered:

```text
STATS pulse>=70 {"metric":"pulse_bpm","window":{"seconds":120.1},"filter":{"min_confidence":0,"where":{"op":">=","value":70}},"samples":119,"mean":71.03,"min":63.71,"max":74.58,"slope_per_min":-0.69,"count_where":92}
```

`min_confidence` drops readings the SDK is unsure of. Presage marks pulse stable at confidence 40, breathing at 45 and HRV at 50, and the `vitals-checkin` skill passes those values.

#### Step 6 — A Live Run

`scripts/live-check.mjs` is an MCP client that starts the real server, calls `vitals_start`, waits for the person to press Allow, sets a `start` mark, polls `vitals_now` every 10 seconds for two minutes, and then asks for statistics since the mark. One run on a laptop's built-in camera:

| Signal | Samples | Mean | Min | Max |
| :--- | ---: | ---: | ---: | ---: |
| Pulse (bpm, confidence ≥ 40) | 119 | 71.03 | 63.71 | 74.58 |
| Breathing (per min, confidence ≥ 45) | 27 | 17.82 | 10.54 | 20.93 |
| HRV RMSSD (ms, confidence ≥ 50) | 53 | 45.41 | 38.2 | 50.12 |
| HRV SDNN (ms, confidence ≥ 50) | 53 | 41.89 | 32.85 | 48.13 |

Blinks counted 11 in the 120.1-second window, 5.49 per minute. Talking was detected in a fraction 0.001 of the 3509 talking samples.

The signals arrive in the order the SDK's windows fill. In the 10-second polls after Allow at 02:11:48, expressions came first, pulse at 02:12:18, breathing at 02:12:28 and HRV at 02:13:09:

```text
02:12:18 now Hold still and record. {"pulse_bpm":"69.8@86", ...}
02:12:28 now Hold still and record. {"pulse_bpm":"70.8@100","breathing_bpm":"18.8@88", ...}
02:13:09 now Hold still and record. {"pulse_bpm":"73.3@83","breathing_bpm":"10.4@42","hrv_rmssd_ms":"38.4@75","hrv_sdnn_ms":"33.2@75", ...}
```

At the end `vitals_stop` turned the camera off:

```text
[vitals] camera off
02:13:49 vitals_stop -> false
```

🔎 Tip: HRV needs about 60 seconds of readings before its first value, so a two-minute window holds about one minute of HRV. For a trend, mark the start of a task and compare the windows afterwards with `vitals_compare`.

---

## Prize Categories

**Best Accessibility or Wellbeing Use.**

Vitals MCP is for people who spend long stretches at a keyboard with a coding agent and lose track of themselves while they do it. The agent is already there and already talking to them, so it is the natural thing to ask "how am I doing?" or "tell me when my breathing settles after this deploy".

It is built to be respectful of that person. The camera turns on only when they agree, for a time they can see, and turns itself off. The agent receives numbers, never images. Every figure it states comes from the server, with the filter attached, so a reading is never invented. The readings are everyday wellness signals, and the agent's instructions forbid diagnosis and medical advice and limit it to ordinary suggestions: a short break, a glass of water, a few slow breaths, looking away from the screen.

---

## Consent and Data Handling

- **Consent first.** The camera turns on only after the person agrees, in the MCP client's consent prompt when it supports one, or with the **Allow camera** button on the local panel. The agent cannot press that button.
- **Time-limited.** The camera turns off after the requested minutes (60 at most), on `vitals_stop`, on the panel's **Stop camera** button, or when the server exits.
- **Frames stay on the machine.** Frames go from the camera to the SDK in the local Node process. No frame is written to disk or sent to the panel or the agent.
- **Short retention.** Readings are kept in memory for one hour at most and deleted by `vitals_forget`, the panel's **Forget readings** button, or when the server exits. Nothing is written to disk.
- **Local panel.** The panel listens on `127.0.0.1` only, rejects other `Host` headers, and its buttons need a per-run token.
- **Network.** The SDK opens an authenticated session with Presage's servers using the person's API key.
- **SDK telemetry is off** (`enableTelemetry: false`). See Presage's Telemetry & Privacy page.
- **AI service use.** The readings the agent receives, and anything it quotes, become part of the agent's conversation with its model provider (Anthropic, for Claude Code). The server itself calls no AI service.
- **Wellbeing only.** It makes no health or medical claims and takes no decisions from the numbers.

---

#### Summary

The goal of this article was to give a coding agent live, consented readings of the person at the keyboard with the Presage SmartSpectra SDK. The key to the solution was putting consent and arithmetic in the server: the camera turns on only on the person's Allow, and every number the agent quotes is computed and filtered before it reaches the model. The results were:

- 🟢 Pulse, breathing, HRV, blinks, talking and three expressions reach the agent through seven MCP tools
- 🟢 The camera turned on only after Allow was pressed on the local panel, and turned off on `vitals_stop`
- 🟢 In 10-second polls, pulse first showed 30 seconds after Allow, breathing at 40 seconds and HRV at 81 seconds
- 🟢 The server answered "pulse ≥ 70" with an exact count of 92 from 119 samples, and echoed the filter it applied
- 🟢 In Claude Code the consent prompt appears in the terminal, and Claude left out a breathing figure whose confidence was below Presage's stable mark
- 🟢 The SDK's positioning hints ("No face found.", "Place more of the chest in view.") reach the agent unchanged
- ⚠️ The SDK needs the face and upper chest in frame and still before it sends pulse or breathing
- ⚠️ After a camera session, the SDK's native code printed a memory error as the process exited; the camera was already off and no reading was lost

Scope: one Linux x86_64 laptop with its built-in camera, SmartSpectra Node SDK 3.5.0, MCP TypeScript SDK 1.32.2, Node v24.24.0, measured on 2026-12-15 with one two-minute run driven by the repo's MCP client script and one recorded Claude Code check-in (Claude Code 2.1.347). macOS and Windows were not tested.

The strategy for giving a coding agent consented, real-time human signals with the SmartSpectra SDK was validated with an incremental step by step approach.

This app and article were created with the help of AI: the code and the write-up were built with Claude Code, and every figure was checked against the run logs in the repo's `docs/devto/evidence/`.

---

#### References

- The code: https://github.com/xbill9/vitals-mcp
- Presage SmartSpectra SDK documentation: https://smartspectra.presagetech.com/docs/
- SDK Telemetry & Privacy: https://smartspectra.presagetech.com/docs/telemetry-and-privacy
- SmartSpectra Node SDK on npm: https://www.npmjs.com/package/@smartspectra/node-sdk
- Model Context Protocol: https://modelcontextprotocol.io
- The challenge: https://dev.to/challenges/presage-2026-12-09
