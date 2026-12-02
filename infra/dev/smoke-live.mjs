#!/usr/bin/env node
// Morning check of the whole live path on a running stack (Node 24, no dependencies):
// sign in through the gateway, scan a photo, start a cooking session, open the live stream,
// say "next" and send a camera frame, and print which model answered each time.
//
//   node infra/dev/smoke-live.mjs [photo.jpg]          # gateway http://localhost:8000
//   API_URL=http://192.168.1.10:8000 node infra/dev/smoke-live.mjs photo.jpg
//
// TEST_SMS_CODE comes from .env (read automatically when run from the repository root).
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const API = (process.env.API_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
const env = existsSync('.env') ? Object.fromEntries(readFileSync('.env', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^['"]|['"]$/g, '')])) : {};
const CODE = process.env.TEST_SMS_CODE ?? env.TEST_SMS_CODE;
if (!CODE) { console.error('TEST_SMS_CODE not found: run from the repository root (with .env) or set it'); process.exit(2); }
// A small orange-circle JPEG when no photo is given: enough to see the path work, not to judge the model.
const TINY = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCABgAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD1qiiiuU2CiiigAooooAKKKKACiiigAooooAKKKKACkZlRSzMFVRkknAAoZlRSzMFVRkknAArk9Z1lr5jBAStup+hkPqfb2/yMK9eNGN3ubUKEqsrLY073xLbwl47ZDM6nAY8J9ffn/wDXWVL4i1GRgVkSIYxhEGP1zWXRXi1MXWm97eh7EMLSgtr+ppx+IdSRwzTLIB/CyDB/LBrStPFEbALeRFGzjfHyv5dR+tc1RShiq0H8V/Uc8NSktvuPQY5ElQPG6uh6MpyDTq4zStVk02bBy8Dn50/qPf8AnXYQzR3EKyxOHRxkEV7OHxEa0fM8ivh5UX5D6KKK6TnCiiigDF8S3phtUto5CrynLAf3Pf6n+Rrlq1PEUrSau6kDEaqox6Yz/WsuvnsXUc6z8tD3sLBQpLz1CiiiuU6QooooAK6HwxendJZySHBG6IHoPUD+ePY1z1XNJlaHVbZlAJMgXn0PB/nW+HqOFVMwxEFOm0dvRRRX0h8+FFFFAHH+IY2TWJWYYDqrL7jGP5g1mV0vii0DQx3ig7kOxsDPHY+3P865qvncVBwrS89T38NNSpL7gooormOgKKKKACrelxtLqlsqDJEqt+AOT+gqpW74YtBJcyXTA4iG1OOMnrz7D+dbUIOdWMUY15qFNs6aiiivpT54KKKKAGyRrLE0bjKOpVh6g1x2q6VJps2Rl4HPyP8A0Pv/ADrs6ZNDHcQtFKgdHGCDXNiMPGtHzOjD13Rl5Hn9FdDe+GGy8lnKCM5ET9h6A/4/nWVLpOoQsFa0lJIz8i7h+YzXiVMPVg9UexDEU5rRlOircel38rhFs5gT/eQqPzPFaVp4YnkAa6lEIz9xfmbHfnoP1pQoVZu0YjnXpwWrM3T9Pm1G48uPhRy7kcKP8fauztbaO0tkt4gdiDAyck0W1rBaQ+VbxhEznA7mpa9vDYZUVd7nj4jEOs7LYKKKK6jmCiiigAooooAKKKKACiiigAooooAKKKKAP//Z';
const photo = process.argv[2] ? readFileSync(process.argv[2]).toString('base64') : TINY;

let failed = false;
const ok = (label, detail = '') => console.log(`✔ ${label}${detail ? '  ' + detail : ''}`);
const bad = (label, detail = '') => { failed = true; console.log(`✖ ${label}${detail ? '  ' + detail : ''}`); };
const who = s => !s ? '' : `answered by ${s.provider}/${s.model}` + (s.fallback_used ? '  ⚠ FALLBACK: our model did not answer in time (is Ollama running and warmed up?)'
  : s.provider === 'mock' ? '  ⚠ the published config is still mock: publish a local one in the admin AI page' : '');

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Accept-Language': 'uz' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = randomUUID(); }
  const r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}

try {
  const phone = '+99890' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  const ch = await call('/v1/auth/otp', { method: 'POST', body: { phone, purpose: 'login' } });
  if (ch.status !== 202) throw new Error(`sign-in: ${ch.status} ${JSON.stringify(ch.body)}`);
  const s = await call('/v1/auth/otp/verify', { method: 'POST', body: { challenge_id: ch.body.challenge_id, code: CODE, device_id: randomUUID() } });
  if (s.status !== 200) throw new Error(`verify: ${s.status} ${JSON.stringify(s.body)}`);
  const token = s.body.access_token;
  ok('signed in through the gateway', phone);

  const t0 = Date.now();
  const scan = await call('/v1/scans', { method: 'POST', token, body: { image_base64: photo } });
  if (scan.status === 200) ok(`scan ${scan.body.status} in ${Date.now() - t0} ms`, `${(scan.body.products ?? []).map(p => p.name).join(', ') || 'nothing recognised'}; ${who(scan.body.source)}`);
  else bad('scan', `${scan.status} ${JSON.stringify(scan.body)}`);

  const plov = (await call('/v1/recipes/plov')).body;
  const sid = randomUUID();
  const started = await call('/v1/me/cooking-sessions', { method: 'POST', token, body: { session_id: sid, recipe_id: plov.id } });
  if (started.status !== 201) throw new Error(`session: ${started.status} ${JSON.stringify(started.body)}`);
  const tk = await call('/v1/live/tickets', { method: 'POST', token, body: { session_id: sid } });
  if (tk.status !== 201) throw new Error(`ticket: ${tk.status} ${JSON.stringify(tk.body)}`);
  ok('cooking session and live ticket', tk.body.ws_url);

  const ws = new WebSocket(`${tk.body.ws_url}?ticket=${encodeURIComponent(tk.body.ticket)}&lang=uz`);
  const inbox = [], waiters = [];
  ws.onmessage = e => { const m = JSON.parse(String(e.data)); const w = waiters.shift(); w ? w(m) : inbox.push(m); };
  const next = (ms = Number(process.env.SMOKE_WAIT_MS || 60000)) => new Promise((res, rej) => { const m = inbox.shift(); if (m) return res(m); waiters.push(res); setTimeout(() => rej(new Error('no answer within ' + ms + ' ms')), ms); });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('WebSocket did not open: is ' + tk.body.ws_url + ' reachable from here? (LIVE_PUBLIC_URL)')); });
  const snap = await next();
  ok('stream open', `step ${snap.session?.current_step}`);

  let t = Date.now();
  ws.send(JSON.stringify({ type: 'utterance', request_id: 'smoke-' + randomUUID(), text: 'Tayyor, keyingi qadam' }));
  let m = await next();
  if (m.type === 'suggestion') ok(`voice "next" in ${Date.now() - t} ms`, `applied=${m.applied} step=${m.session?.current_step ?? '-'} "${m.suggestion?.text}"; ${who(m.source)}`);
  else bad('voice "next"', JSON.stringify(m));

  t = Date.now();
  ws.send(JSON.stringify({ type: 'frame', request_id: 'cam-' + randomUUID(), image_base64: photo }));
  m = await next();
  if (m.type === 'suggestion') ok(`camera frame in ${Date.now() - t} ms`, `${m.suggestion?.action} confirm=${m.requires_confirmation} "${m.suggestion?.text}"; ${who(m.source)}`);
  else if (m.type === 'degraded') bad('camera frame', `degraded: ${m.reason}`);
  else bad('camera frame', JSON.stringify(m));
  ws.close();
} catch (err) {
  bad('stopped', err.message);
}
process.exit(failed ? 1 : 0);
