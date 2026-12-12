// Probe: which metrics arrive for this key and camera. Prints one line per event type.
import * as S from '@smartspectra/node-sdk';
const secs = Number(process.argv[2] || 30);
const sdk = new S.SmartSpectraSDK({
  apiKey: process.env.SMARTSPECTRA_API_KEY,
  requestedMetrics: [...S.breathingMetrics, ...S.cardioMetrics, ...S.faceMetrics],
  enableTelemetry: false, logLevel: S.SmartSpectraLogLevel.kWarning,
});
const seen = {}; const val = {};
const bump = (k) => (seen[k] = (seen[k] || 0) + 1);
sdk.on('error', (c, m, r) => console.log('ERROR', c, m, 'retryable=', r));
sdk.on('processingStatus', (s) => console.log('STATUS', s));
sdk.on('validationStatus', (c, _t, h) => bump(`valid ${c} ${h}`));
sdk.on('metrics', (buf) => {
  const m = S.decodeMetrics(buf);
  const walk = (o, p) => { for (const [k, v] of Object.entries(o || {})) {
    if (Array.isArray(v)) { if (v.length) { bump(p + k); val[p + k] = v[v.length - 1]; } }
    else if (v && typeof v === 'object' && !Buffer.isBuffer(v)) walk(v, p + k + '.'); } };
  walk(m.toJSON ? m.toJSON() : m, '');
});
sdk.useCamera(process.env.CAMERA ? S.CameraSelection.byId(process.env.CAMERA) : S.CameraSelection.default);
sdk.start();
setTimeout(async () => {
  await sdk.stopAsync(); await sdk.destroy();
  for (const [k, n] of Object.entries(seen).sort()) console.log(String(n).padStart(6), k, val[k] ? JSON.stringify(val[k]).slice(0, 160) : '');
  process.exit(0);
}, secs * 1000);
