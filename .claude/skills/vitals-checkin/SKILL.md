---
name: vitals-checkin
description: Use when the person asks how they are doing, asks for a check-in or a break suggestion, asks about their pulse, breathing, HRV, blinking or stress while working, or wants to compare how they were before and after a task. Uses the vitals MCP tools (vitals_start, vitals_now, vitals_stats, vitals_mark, vitals_compare, vitals_stop).
---

# Vitals check-in

The `vitals` MCP server reads the person's pulse, breathing rate, HRV, blinks, talking and smile/surprise/neutral scores from their webcam through the Presage SmartSpectra SDK.

## Rules

1. **Consent first.** Call `vitals_start` with a one-line `reason` the person will read. If it returns `consent: "needed"`, tell them to open the panel URL it gives and press Allow. Never call it again to get around a refusal.
2. **The server does the arithmetic.** Every mean, count, rate, trend or difference you state comes from `vitals_stats` or `vitals_compare`. Never average or count samples yourself. Read back the `filter` in the result and check it matches the question (`>=` vs `>`, the window).
3. **Wait for the windows.** Pulse needs about 12 s of stillness, breathing rate 30 s, HRV 60 s. If `vitals_now` shows no value or a `readiness.hint` such as "Move up", pass the hint on and try again later. Do not guess.
4. **Confidence.** Presage marks readings stable at confidence 40 (pulse), 45 (breathing) and 50 (HRV). Pass `min_confidence` at those values when you report a figure, and say when too few samples remain.
5. **Wellbeing, not medicine.** These are everyday wellness readings from a webcam. Never diagnose, never name a condition, never give medical advice. Suggest ordinary things: a short break, a glass of water, a few slow breaths, looking away from the screen.
6. **Turn it off.** Call `vitals_stop` when the check-in is done, unless the person asked to keep measuring.

## A check-in

1. `vitals_start` (minutes: 5, reason: "a quick check-in").
2. Ask the person to sit still facing the camera for a minute. Then `vitals_now`.
3. `vitals_stats` for `pulse_bpm` (min_confidence 40), `breathing_bpm` (45) and `blinks` over the last 60 s.
4. Report the numbers in one short paragraph, then at most one suggestion.
5. `vitals_stop`.

## Before and after a task

`vitals_mark` with label "start" when the task begins. Afterwards, `vitals_compare` with a = `{until_mark: "start", window_s: 120}` and b = `{since_mark: "start"}`, and report `b_minus_a` as given.
