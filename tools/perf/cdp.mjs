// Headless Chrome on the machine's own GPU, driven through its debugging port (no Playwright, no network). Used by sky-ab.mjs and
// cloud-cover.mjs. open(builds, port): builds = [{ name, dir, q }]; page(i) loads build i and returns ev(expression).
import { spawn } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
export const parseBuild = (a) => { const i = a.indexOf('='), [dir, q = ''] = a.slice(i + 1).split('?'); return { name: a.slice(0, i), dir, q: q && '?' + q }; };
export async function open(builds, PORT = 8871, maxMs = 1200000) {
  const DBG = PORT + 600;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const srv = http.createServer((q, s) => { const [, k, f] = q.url.split('?')[0].split('/'); const b = builds[+k]; try { s.setHeader('content-type', f ? 'application/octet-stream' : 'text/html'); s.end(fs.readFileSync(path.join(b.dir, f || 'index.html'))); } catch { s.statusCode = 404; s.end(); } }).listen(PORT, '127.0.0.1');
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-ab-'));
  const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${prof}`, '--no-first-run', '--mute-audio', '--window-size=1600,900', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  const stop = (c) => { chrome.kill(); srv.close(); process.exit(c); };
  setTimeout(() => { console.error('timed out'); stop(1); }, maxMs).unref();
  const json = async (p, o) => (await fetch(`http://127.0.0.1:${DBG}/json${p}`, o)).json();
  for (let i = 0; ; i++) { try { await json('/version'); break; } catch { if (i > 50) throw new Error('no Chrome'); await wait(200); } }
  async function page(i) {
    const url = `http://127.0.0.1:${PORT}/${i}/${builds[i].q}`;
    const t = await json('/new?about:blank', { method: 'PUT' }), ws = new WebSocket(t.webSocketDebuggerUrl), P = {}; let n = 0;
    await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (P[d.id]) { P[d.id](d); delete P[d.id]; } };
    const cmd = (method, params = {}) => new Promise((r, j) => { const id = ++n; P[id] = r; ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (P[id]) j(new Error('timeout ' + method)); }, 120000).unref(); });
    const ev = async (expression) => { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false });
    await cmd('Page.navigate', { url });
    for (let i = 0; i < 300; i++) { try { if (await ev('!!(window.__jl && __jl.game.state === "menu")')) break; } catch { /* loading */ } await wait(300); }
    return ev;
  }
  return { page, stop };
}
