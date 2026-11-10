// tools/b3d-formlink-sweep.mjs — перебор стратегии связи «крепёж → форма».
//
// Файл корпуса разбирается ОДИН раз, после чего для каждой стратегии
// строится наша модель и сверяется с эталонным model.xml (по x,y,диаметру).
//
// Запуск: node tools/b3d-formlink-sweep.mjs [--dir DIR] [--only A,B] [--maxmb N] [--full]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const VARIANTS = [
  { name: 'имя (прежнее)', link: 'name' },
  { name: 'хеш однозначный', link: 'unique' },
  { name: 'авто (уник+поле+имя)', link: 'auto' },
  { name: 'хеш по имени поля', link: 'named' },
  { name: 'СТРОГО хеш (без имени)', link: 'hash' },
  { name: 'битая ссылка ⇒ нет формы', link: 'hashref' },
  { name: 'пофайловое поле (0.3)', link: 'reffile:0.3' },
  { name: 'пофайловое поле (0.5)', link: 'reffile:0.5' },
  { name: 'пофайловое поле (0.7)', link: 'reffile:0.7' },
  { name: 'пофайловое поле (0.9)', link: 'reffile:0.9' },
  { name: 'поле-ссылка по статистике', link: 'fieldref' },
  { name: 'поле-ссылка (ratio≥0.5)', link: 'fieldref:0.5' },
];

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};

function refPanels(xml) {
  const out = [];
  const parentNodeAt = (pos) => {
    let best = null;
    const re = /<node\b([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(xml)) && m.index < pos) {
      if (m[2] === '/') continue;
      best = attrsOf(m[1]);
    }
    return best || {};
  };
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((b) => attrsOf(b[1]));
    out.push({ uid: parentNodeAt(pm.index).uid || '', holes });
  }
  return out;
}

function ourPanels(node, acc = []) {
  if (node.panel) acc.push(node);
  for (const c of node.children || []) ourPanels(c, acc);
  return acc;
}

const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

const stats = VARIANTS.map(() => ({ hit: 0, miss: 0, spur: 0 }));
const perFile = new Map();

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = new Uint8Array(fs.readFileSync(file));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);

  for (let vi = 0; vi < VARIANTS.length; vi++) {
    const ours = ourPanels(toViewerModel(roots, { formLink: VARIANTS[vi].link }).root);
    const n = Math.min(ours.length, refs.length);
    let hit = 0; let miss = 0; let spur = 0;
    for (let i = 0; i < n; i++) {
      const refH = new Map();
      for (const h of refs[i].holes) refH.set(hkey(h), h);
      const ourH = new Set((ours[i].panel.holes || []).map(hkey));
      for (const k of ourH) if (refH.has(k)) hit++; else spur++;
      for (const k of refH.keys()) if (!ourH.has(k)) miss++;
    }
    const s = stats[vi];
    s.hit += hit; s.miss += miss; s.spur += spur;
    const pf = perFile.get(base) || {};
    pf[VARIANTS[vi].name] = { hit, miss, spur };
    perFile.set(base, pf);
  }
  process.stdout.write('.');
}

console.log('\n=== ПЕРЕБОР СТРАТЕГИИ СВЯЗИ «КРЕПЁЖ → ФОРМА» ===');
console.log('стратегия                   совпало  не найдено  лишних   полнота  точность');
VARIANTS.forEach((v, i) => {
  const s = stats[i];
  const total = s.hit + s.miss;
  const full = total ? ((s.hit / total) * 100).toFixed(2) : '—';
  const prec = (s.hit + s.spur) ? ((s.hit / (s.hit + s.spur)) * 100).toFixed(2) : '—';
  console.log(`${v.name.padEnd(24)} ${String(s.hit).padStart(7)} ${String(s.miss).padStart(11)} ${String(s.spur).padStart(8)}   ${String(full).padStart(6)}%  ${String(prec).padStart(6)}%`);
});

if (argv.includes('--full')) {
  console.log('\n=== ПОФАЙЛОВО (не найдено / лишних) ===');
  for (const [base, pf] of perFile) {
    const parts = VARIANTS.map((v) => {
      const p = pf[v.name];
      return p ? `${p.miss}/${p.spur}` : '—';
    });
    console.log(`${base.padEnd(18)} ${parts.join('  ')}`);
  }
  console.log('варианты: ' + VARIANTS.map((v) => v.name).join(' | '));
}
