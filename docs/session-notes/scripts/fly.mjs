// Fast gate-to-gate test flight: headless Chrome, drawing and sound switched off, 8x time where the game allows it.
// Recovered from the "WSSS new SIDs/STARs" session (2026-12-22), without its screenshot part.
//   node docs/session-notes/scripts/fly.mjs CGK-SIN [02|*] [K]     (after `node build.mjs`)
// The second argument is the enroute route number (* = the first one offered). K (1, 2, 3 ...) keeps parallel
// flights apart: ports and browser profile; up to 8 at once worked. DIR=<folder with index.html> tests another build.
// WX=fair|cloudy, AC=b738 choose weather and type. An "Uncaught" error from completeFlight after the results is
// expected here: the test has no career booking.
import { spawn } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [, , RT, EN = '*', K = '1'] = process.argv;
if (!RT) { console.log('usage: node fly.mjs CGK-SIN [02|*] [K]'); process.exit(1); }
const PORT = 8691 + +K, DBG = 9233 + +K, WX = process.env.WX || 'cloudy', AC = process.env.AC || 'b738';
const html = fs.readFileSync(path.join(process.env.DIR || new URL('../../../dist', import.meta.url).pathname, 'index.html'));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'jetline-fly-'));
const srv = http.createServer((q, s) => { if (q.url.split('?')[0] === '/') { s.setHeader('content-type', 'text/html'); s.end(html); } else { s.statusCode = 404; s.end(); } }).listen(PORT, '127.0.0.1');
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=' + DBG, '--user-data-dir=' + prof, '--window-size=1280,720', '--mute-audio', '--no-first-run', '--disable-background-timer-throttling', `http://127.0.0.1:${PORT}/?autopilot`], { stdio: 'ignore' });
process.on('exit', () => ch.kill());
const S = (ms) => new Promise((r) => setTimeout(r, ms));
let t; for (let i = 0; i < 60 && !t; i++) { await S(500); try { t = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find((x) => x.type === 'page'); } catch {} }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let n = 0; const P = {}, logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (P[d.id]) { P[d.id](d); delete P[d.id]; } if (d.method === 'Runtime.exceptionThrown') logs.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300)); };
const cmd = (method, params = {}) => new Promise((r, j) => { const id = ++n; P[id] = r; ws.send(JSON.stringify({ id, method, params })); setTimeout(() => j(new Error('timeout ' + method)), 180000).unref(); });
const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result.exceptionDetails ? JSON.stringify(r.result.exceptionDetails).slice(0, 600) : r.result.result.value; };
await cmd('Runtime.enable');
// startStage before the UI is set up fails with "applySound is not a function"
for (let i = 0; i < 120; i++) { if (await ev('!!(window.__jl&&__jl.game&&__jl.game.routes&&__jl.game.applySound)') === true) break; await S(500); }
await S(2000);
console.log('start', await ev(`(async()=>{const g=__jl.game;g.weather='${WX}';const r0=g.routes.find(r=>r.id==='${RT}');
 const v=r0&&(r0.variants||[r0]).find((v,i)=>'${EN}'==='*'?i===0:v.enroute==='${EN}');if(!v){window.o={err:'route not offered'};return 'route not offered'}
 await g.startStage(g.pilotStage({route:v,slot:'morning',flightNo:'JL 990',aircraft:'${AC}',dep:540,open:true}));const o=window.o={enroute:v.enroute};
 const z=()=>{};window.requestAnimationFrame=()=>0;g.render=z;g.audio.update=z;g.hud.draw=z;g.minimap.draw=z;
 const c=new MessageChannel();let t=performance.now()+1000,n=0;g.last=t;g.nextFrameT=undefined;
 c.port1.onmessage=()=>{try{for(let i=0;i<40;i++){t+=34;if(g.state==='playing'&&g.canAccelerate())g.timeScale=8;g.frame(t);n++;if(!o.off&&g.mission.score.penalties.some(p=>/pavement/.test(p.label))){const A=g.world.airports.reduce((p,q)=>Math.hypot(q.x-g.ac.x,q.z-g.ac.z)<Math.hypot(p.x-g.ac.x,p.z-g.ac.z)?q:p),x=g.ac.x-A.x,z=g.ac.z-A.z,a=x*A.fx+z*A.fz,b=x*A.rx+z*A.rz;let N=null,D=1e9;for(const q of A.nodes?A.nodes.values():[]){const d=Math.hypot(q.a-a,q.b-b);if(d<D){D=d;N=q.id}}o.off={ap:A.id,a:Math.round(a),b:Math.round(b),node:N,m:Math.round(D),phase:g.mission.phase,kt:Math.round((g.ac.gs||g.ac.speed||0)*1.944)}}}}catch(e){o.err=String(e.stack);return}
  const m=g.mission;o.phase=m.phase;if(m.arr&&m.arr.ident)o.rwy=m.arr.ident(m.arrDir);o.t=Math.round(m.t);
  if(g.state==='results'||g.state==='crashed'||m.failed||n>400000){const s=m.score.cats;Object.assign(o,{end:g.state,failed:m.failed,touchdown:m.touchdown&&m.touchdown.vs,missed:[...s.boxes.notes,...s.appBoxes.notes].filter(x=>!/passed/.test(x)),parking:s.parking.notes,penalties:m.score.penalties});return}
  c.port2.postMessage(0)};c.port2.postMessage(0);return JSON.stringify(o)})()`));
const T = Date.now(); let o = {};
while (Date.now() - T < 20 * 60000) { await S(1000); o = JSON.parse(await ev('JSON.stringify(window.o)') || '{}'); if (o.end || o.err) break; }
console.log(RT, Math.round((Date.now() - T) / 1000) + ' s', JSON.stringify(o), '\nerrors:', logs.join('\n') || 'none');
ws.close(); srv.close(); process.exit(o.end === 'results' && !o.failed ? 0 : 1);
