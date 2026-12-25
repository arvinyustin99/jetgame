// Many test flights in ONE hidden Chrome, started once in the background (fly.mjs starts one per flight, which takes the
// focus on macOS). Same flight as fly.mjs. Results are appended to OUT as they land, so a stopped run can go on.
//   node docs/session-notes/scripts/fly-many.mjs OUT.jsonl LIST.json [tabs=2]     DIR=<folder with index.html>
// LIST.json: [["CGK-SIN", "01", "b738"], …]; pairs already in OUT are skipped.
import { spawn } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [, , OUT, LIST, TABS = '2'] = process.argv, PORT = 8650, DBG = 9240;
const src = fs.readFileSync(new URL('./fly.mjs', import.meta.url), 'utf8');
// the flight itself is taken from fly.mjs, so the two cannot drift apart
const body = src.slice(src.indexOf('await ev(`(async()=>{') + 'await ev(`'.length, src.indexOf('return JSON.stringify(o)})()`') + 'return JSON.stringify(o)})()'.length);
const flight = (RT, EN, AC, WX = 'cloudy') => new Function('RT', 'EN', 'AC', 'WX', 'return `' + body + '`')(RT, EN, AC, WX);
const html = fs.readFileSync(path.join(process.env.DIR || new URL('../../../dist', import.meta.url).pathname, 'index.html'));
const srv = http.createServer((q, s) => { if (q.url.split('?')[0] === '/') { s.setHeader('content-type', 'text/html'); s.end(html); } else { s.statusCode = 404; s.end(); } }).listen(PORT, '127.0.0.1');
const done = new Set(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).slice(0, 2).join('/')) : []);
const jobs = JSON.parse(fs.readFileSync(LIST, 'utf8')).filter((j) => !done.has(j[0] + '/' + j[1])), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'jetline-many-'));
spawn('open', ['-g', '-j', '-n', '-a', 'Google Chrome', '--args', '--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${prof}`, '--window-size=1280,720', '--mute-audio', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--use-angle=metal']);
const json = async (p, o) => (await fetch(`http://127.0.0.1:${DBG}/json${p}`, o)).json();
let ver; for (let i = 0; i < 60 && !ver; i++) { try { ver = await json('/version'); } catch { await wait(300); } }
if (!ver) { console.log('no Chrome'); process.exit(1); }
const connect = async (url) => { const ws = new WebSocket(url), P = {}; let n = 0; await new Promise((r) => (ws.onopen = r)); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (P[d.id]) { P[d.id](d); delete P[d.id]; } };
  return { ws, cmd: (method, params = {}) => new Promise((r) => { const id = ++n; P[id] = r; ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (P[id]) { delete P[id]; r({ result: {} }); } }, 60000).unref(); }) }; };
async function fly([RT, EN, AC]) {
  const t = await json('/new?about:blank', { method: 'PUT' }), { ws, cmd } = await connect(t.webSocketDebuggerUrl);
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result && r.result.result && r.result.result.value; };
  await cmd('Page.navigate', { url: `http://127.0.0.1:${PORT}/?autopilot` });
  for (let i = 0; i < 120; i++) { if (await ev('!!(window.__jl&&__jl.game&&__jl.game.routes&&__jl.game.applySound)') === true) break; await wait(400); }
  await wait(1500); await ev(flight(RT, EN, AC));
  let o = null; for (const T = Date.now(); Date.now() - T < 240000;) { await wait(1000); const q = JSON.parse(await ev('JSON.stringify(window.o||{})') || '{}'); if (q.end || q.err) { o = q; break; } }
  ws.close(); await fetch(`http://127.0.0.1:${DBG}/json/close/${t.id}`).catch(() => {}); return o;
}
const stop = async () => { try { const b = await connect(ver.webSocketDebuggerUrl); b.ws.send('{"id":1,"method":"Browser.close"}'); await wait(500); } catch { /* gone */ } process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
await Promise.all(Array.from({ length: +TABS }, async () => { while (jobs.length) { const j = jobs.shift(), o = await fly(j).catch((e) => ({ err: String(e) })); fs.appendFileSync(OUT, JSON.stringify([...j, o]) + '\n'); } }));
console.log('finished'); await stop();
