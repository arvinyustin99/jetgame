import * as esbuild from 'esbuild';
import fs from 'node:fs';
import { writeRouteMapModule } from './tools/routemap-data.mjs';
import { writeAerodromeModule, writeLandcoverModule, writeDemModule, writeHousesModule } from './tools/aerodromes.mjs';
import { writeProcedureModule } from './tools/procedures/build-data.mjs';

const minify = !process.argv.includes('--dev');
// --out=DIR writes the build elsewhere (parallel work: each agent previews its own copy); default dist
const OUT = (process.argv.find((a) => a.startsWith('--out=')) || '--out=dist').slice(6);
const ad = writeAerodromeModule();
const lcm = writeLandcoverModule(); // v1.12: satellite ground canvases
console.log('landcover:', Object.entries(lcm).map(([k, v]) => `${k} ${v}`).join(', ') || 'none');
console.log('houses:', JSON.stringify(writeHousesModule())); // v2.0
const dem = writeDemModule(); // v1.12: measured terrain heights
console.log('terrain heights:', Object.entries(dem).map(([k, v]) => `${k} ${v}`).join(', ') || 'none');
console.log(`aerodromes: ${Object.keys(ad.aerodromes).join(', ')}`);
for (const w of ad.warnings) console.warn('aerodrome warning:', w);
const pr = writeProcedureModule();
console.log(`procedures: ${pr.pairs} enroute pairs, ${pr.airports} airports, ${pr.fixes} fixes`);
const rm = writeRouteMapModule();
console.log(`route map: ${rm.routes.length} routes (${(rm.pruned || []).length} without an enroute file left out), ${Object.keys(rm.airports).length} airports, ${Object.keys(rm.dupes).length} reused fix codes`);
for (const w of rm.warnings) console.warn('route map warning:', w);
const r = await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  minify,
  target: 'es2020',
  write: false,
  legalComments: 'none',
  loader: { '.glb': 'binary' }, // v1.8: embedded aircraft models
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('template.html', 'utf8').replace('/*__GAME_JS__*/', () => js);
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/index.html`, html);
fs.mkdirSync(`${OUT}/assets`, { recursive: true });
// static assets (menu backgrounds etc.) are copied next to index.html
if (fs.existsSync('assets')) for (const f of fs.readdirSync('assets')) fs.copyFileSync(`assets/${f}`, `${OUT}/assets/${f}`);
fs.writeFileSync(`${OUT}/assets/README.txt`, 'Put the music files here (this folder sits next to index.html):\n  main_menu_music.mp3        main menu\n  taxiing_music.mp3          boarding, taxi out and taxi in (silent if missing)\n  takeoff_music.mp3          climb from liftoff to cruise (the takeoff roll is silent)\n  light_cruising_music.mp3   cruise, daytime flights\n  dark_crusing_music.mp3     cruise, daybreak and night flights\n  landing_music.mp3          descent until the final approach (final approach and landing are silent)\n  flight_summary_music.mp3   results screen after the session (silent if missing)\nEach loops until the mode changes or the flight ends. Missing files fall back to the built-in tracks, except taxi and summary.\n\nMenu click sound: click_menu_music.mp3 (plays on every click in the main menu).\n\nMain-menu backgrounds: main_menu_background_01.jpg, main_menu_background_02.jpg, ... (numbered from 01, no gaps).\nThe menu shows them in order and cross-fades to the next one every 30 seconds.\n');
// the save folder the game writes to when the player links the game folder (Records → Link game folder…)
fs.mkdirSync(`${OUT}/saves`, { recursive: true });
fs.writeFileSync(`${OUT}/saves/README.txt`, 'JETLINE saves land here as saves_YYYYMMDD_HHMMSS_mmm.json (local date, time and milliseconds: one name per save).\nIn Chrome/Edge, open Records > "Link game folder..." in the game and pick this dist folder (the folder that contains index.html).\nExit game > Save & exit writes one; on start the game loads the newest save (latest timestamp, then most recently modified).\nSaves from v1.5 and older (save_YYYYMMDDHH_MMSS_XX.json) can still be loaded.\n');
if (fs.existsSync(`${OUT}/data/saves/README.txt`)) fs.rmSync(`${OUT}/data`, { recursive: true, force: true }); // v1.5 location
console.log(`${OUT}/index.html`, (html.length / 1024).toFixed(0), 'KB');
