// sample-build-shvg.mjs — РЕФЕРЕНС сборки целого шкафа агентом (эталон AB2).
// ШВГ 600x1200x530 навесной: панели → присадка (fast.drill) → model.xml (cp1251)
// → вставка во вьювер через мост. Документация — docs/agents/model-builder.md §9.
// Мир: X — ширина (0..600), Y — высота (0..1200), Z — глубина (0..530); фасад z 530..548.
// Использование: node tools/tmp-build-shvg.mjs [--insert]  (вставка через мост :8766)
import fs from 'node:fs';

const QY = '0;-0.7071;0;0.7071';   // R_y(-90°): local(x,y,z) -> world(-z, y, x)
const QX = '0.7071;0;0;0.7071';    // R_x(+90°): local(x,y,z) -> world(x, -z, y)
const QI = '0;0;0;1';

// ---------- материалы ----------
const MAT_BODY = 'ЛДСП 16мм H1242 ST10 Акация Шеффилд натуральный';
const ART_BODY = 'H1242_ST10_16мм';
const COL_BODY = '788ba0';            // Delphi TColor 0x00BBGGRR
const MAT_MDF = 'AGT TRENDY3 МДФ, одностор., супермат светло-серый 3001';
const ART_MDF = 'AGT4560/3001';
const COL_MDF = 'c8c8c8';
const MAT_HDF = 'ХДФ Белый односторонний';
const ART_HDF = 'HDF Белый 3мм';
const COL_HDF = 'ffffff';
const EDGE = 'Кромка Egger 1х19 H1242 ST10';
const EDGE_ART = 'H1242_ST10_1х19мм';

const FAST_CONFIRM = 'Конфирмат 7х50мм оцинкованный';
const FAST_DOWEL = 'Шкант калиброванный мебельный 8х30мм';
const FAST_HINGE = 'Петля Clip t. B. 110° накл. п.самор.';
const FAST_SHELF = 'Полкодержатель для деревянных полок, оцинкованный';
const FAST_HANGER_L = 'Навеска CAMAR 806 лев';
const FAST_HANGER_R = 'Навеска CAMAR 806 прав';

let uid = 100;
const nextUid = () => ++uid;

const f2 = n => (Math.round(n * 1000) / 1000).toString();

// кватернион -> матрица (xyzw)
function quatMat(q) {
  const [x, y, z, w] = q.split(';').map(Number);
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
const mul3 = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

// ---------- узлы ----------
const panels = [];   // {name,pos,quat,w,h,th,mat,art,col,front, butts:[elemIdx], grooves:[{x0,y0,x1,y1, fromHigh}], holes:[...]}
const fblocks = [];  // блоки крепежа: {name, fasteners:[{name,pos,holes:[{p,dir,d,depth,mode}]}]}

function addPanel(o) { panels.push(o); return o; }

// --- Боковины ---
// local: X -> world Z (0..530), Y -> world Y, толщина local z: лев=worldX 16..0, прав=worldX 600..584
function sidePanel(name, pos, innerLow) {
  // innerLow: local z=0 — внутренняя пласть (левая боковина) или наружная (правая)
  const p = addPanel({
    name, pos, quat: QY, w: 530, h: 1200, th: 16,
    mat: MAT_BODY, art: ART_BODY, col: COL_BODY,
    butts: [1], grooves: [
      // паз ХДФ: ось 10мм от заднего торца (local x=10), w=3, d=8
      { x0: 10, y0: 0, x1: 10, y1: 1200, w: 3, d: 8, fromHigh: !innerLow },
    ],
    holes: [],
  });
  p._side = { innerLow };
  return p;
}
const sideL = sidePanel('Бок лев', '16;0;0', true);
const sideR = sidePanel('Бок прав', '600;0;0', false);

// --- Горизонтальные (дно/крышка/полки): quat R_x(+90), local X -> world X, Y -> world Z, z -> world Y (pos.y - z)
function horizPanel(name, pos, w, d, grooves) {
  return addPanel({
    name, pos, quat: QX, w, h: d, th: 16,
    mat: MAT_BODY, art: ART_BODY, col: COL_BODY,
    butts: [2], grooves: grooves || [], holes: [],
  });
}
// Дно: world X 16..584, Y 0..16, Z 0..530. local y=10 -> world Z=10 (паз от зада)
const bottom = horizPanel('Дно', '16;16;0', 568, 530, [{ x0: 0, y0: 10, x1: 568, y1: 10, w: 3, d: 8, fromHigh: false }]);
// Крышка: pos.y=1200 -> world Y 1184..1200; LowZ=local z=0 -> world Y 1200 (наружная) => паз от HighZ
const top = horizPanel('Крышка', '16;1200;0', 568, 530, [{ x0: 0, y0: 10, x1: 568, y1: 10, w: 3, d: 8, fromHigh: true }]);
// Полки: world Z 0..500
const shelf1 = horizPanel('Полка', '17;466;0', 566, 500);
const shelf2 = horizPanel('Полка', '17;866;0', 566, 500);

// --- Задняя стенка ХДФ 3: world X 16..584, Y 8..1192, Z 8.5..11.5
const back = addPanel({
  name: 'Задняя стенка', pos: '16;8;8.5', quat: QI, w: 568, h: 1184, th: 3,
  mat: MAT_HDF, art: ART_HDF, col: COL_HDF, butts: [], grooves: [], holes: [],
});

// --- Фасад МДФ 18: world X 0..600, Y 0..1200, Z 530..548 (identity quat)
const front = addPanel({
  name: 'Фасад', pos: '0;0;530', quat: QI, w: 600, h: 1200, th: 18,
  mat: MAT_MDF, art: ART_MDF, col: COL_MDF, butts: [], grooves: [], holes: [],
});

// ---------- крепёж ----------
// Каждая дыра крепежа: {p:[x,y,z] (локаль крепежа, грань входа), dir:[dx,dy,dz], d, depth}
// Панельные отверстия считаем трансформацией в ЛСК панели.
const confirmations = [], dowels = [], hinges = [], shelfHolders = [], hangers = [];

// Схема «Евровинт + Шкант -32»: стык 530 -> 2 комплекта: z=82 и 448 (Start/EndIndent 82);
// внутри комплекта конфирмат по центру, шканты ±32.
const jointZ = [82, 448];
const dowelZ = jointZ.flatMap(z => [z - 32, z + 32]);
const jointY = { bottom: 8, top: 1192 };

// Конфирмат (боевой шаблон дыр: 2 секции одной оси)
for (const [side, sx] of [['L', 0], ['R', 600]]) {
  for (const part of ['bottom', 'top']) {
    for (const z of jointZ) {
      const dir = side === 'L' ? [1, 0, 0] : [-1, 0, 0];
      confirmations.push({
        name: FAST_CONFIRM, pos: [sx, jointY[part], z], holes: [
          { p: [0, 0, 0], dir, d: 8, depth: 16, mode: 1 },
          { p: [side === 'L' ? 16 : -16, 0, 0], dir, d: 5, depth: 34, mode: 2 },
        ],
      });
    }
  }
}
// Шканты: вход с внутренней пласти боковины, depth 15
for (const [side, sx] of [['L', 16], ['R', 584]]) {
  const dir = side === 'L' ? [-1, 0, 0] : [1, 0, 0];
  for (const part of ['bottom', 'top']) {
    for (const z of dowelZ) {
      dowels.push({ name: FAST_DOWEL, pos: [sx, jointY[part], z], holes: [{ p: [0, 0, 0], dir, d: 8, depth: 15, mode: 0 }] });
    }
  }
}
// Петли Blum Clip 110°: 3 шт (высота 1200) на ЛЕВОЙ боковине (распашной фасад),
// чашки в фасад (21 от края), планки в боковину (вход с внутренней пласти)
for (const y of [100, 600, 1100]) {
  hinges.push({
    name: FAST_HINGE, pos: [21, y, 530], holes: [
      { p: [0, 0, 0], dir: [0, 0, 1], d: 35, depth: 13.5, mode: 0 },
      { p: [-5, 0, -37], dir: [-1, 0, 0], d: 5, depth: 12, mode: 0 },
      { p: [-5, 32, -37], dir: [-1, 0, 0], d: 5, depth: 12, mode: 0 },
    ],
  });
}
// Полкодержатели: 2 на полку на сторону (z=100, 460)
for (const [side, sx] of [['L', 16], ['R', 584]]) {
  const dir = side === 'L' ? [-1, 0, 0] : [1, 0, 0];
  for (const y of [458, 858]) {
    for (const z of [100, 460]) {
      shelfHolders.push({ name: FAST_SHELF, pos: [sx, y, z], holes: [{ p: [0, 0, 0], dir, d: 5, depth: 13, mode: 0 }] });
    }
  }
}
// Навески CAMAR 806: левая и правая, на боковинах сверху
for (const [side, sx, dirx, nm] of [['L', 16, -1, FAST_HANGER_L], ['R', 584, 1, FAST_HANGER_R]]) {
  hangers.push({
    name: nm, pos: [sx, 1150, 100], holes: [
      { p: [0, 0, 0], dir: [dirx, 0, 0], d: 5, depth: 13, mode: 0 },
      { p: [0, 0, -32], dir: [dirx, 0, 0], d: 5, depth: 13, mode: 0 },
    ],
  });
}

const fblocksData = [
  ['Петли Blum Clip 110', hinges],
  ['Конфирматы 7х50', confirmations],
  ['Шканты 8х30', dowels],
  ['Полкодержатели', shelfHolders],
  ['Навеска CAMAR 806', hangers],
];

// ---------- раздача панельных отверстий (world -> ЛСК панели) ----------
const worldHole = (fh, fpos) => ({
  wp: [fpos[0] + fh.p[0], fpos[1] + fh.p[1], fpos[2] + fh.p[2]],
  wd: fh.dir,
});
function pushPanelHoles(list) {
  for (const fh of list) {
    const { wp, wd } = worldHole(fh.h, fh.pos);
    for (const p of panels) {
      if (!fh.uid) break;
      const m = quatMat(p.quat), pos = p.pos.split(';').map(Number);
      const rel = [wp[0] - pos[0], wp[1] - pos[1], wp[2] - pos[2]];
      const inv = [
        m[0], m[3], m[6],
        m[1], m[4], m[7],
        m[2], m[5], m[8],
      ];
      const lp = mul3(inv, rel), ld = mul3(inv, wd);
      // панель покрывает точку? (толщина по z, контур w×h)
      const inThk = lp[2] >= -0.5 && lp[2] <= p.th + 0.5;
      const inPlane = lp[0] >= -0.5 && lp[0] <= p.w + 0.5 && lp[1] >= -0.5 && lp[1] <= p.h + 0.5;
      if (inThk && inPlane) {
        p.holes.push({ x: lp[0], y: lp[1], z: lp[2], dx: ld[0], dy: ld[1], dz: ld[2], d: fh.h.d, depth: fh.h.depth, mode: fh.h.mode, fast: fh.uid });
      }
    }
  }
}
for (const [, list] of fblocksData) {
  for (const fnode of list) { fnode.uid = nextUid(); }
  for (const fnode of list) {
    for (const h of fnode.holes) pushPanelHoles([{ h, pos: fnode.pos, uid: fnode.uid }]);
  }
}

// ---------- XML ----------
const V = 'visible="1" salonType="0" color="536870911" cutting="1" docs="1" estimate="1" inspect="1"';
const attr = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function contourXml(w, h) {
  const pts = [[0, 0], [w, 0], [w, h], [0, h]];
  let s = '<contour ccw="1">\n';
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4];
    s += `       <e t="line" p1="${f2(a[0])};${f2(a[1])}" p2="${f2(b[0])};${f2(b[1])}"/>\n`;
  }
  return s + '      </contour>';
}
function groovesXml(p) {
  if (!p.grooves.length) return '';
  let s = '      <cuts>\n';
  for (const g of p.grooves) {
    // ymin: от LowZ (0) или от HighZ (th-8)
    const y0 = g.fromHigh ? p.th - g.d : 0;
    s += '       <cut name="Задняя стенка в паз" sign="ЗС 3х8" type="0" front="0" thick="0" ptype="2" w="3" d="8" ang="0" r="0" off="-1.5" off2="0" pname="ЗС" psign="ЗС 3х8">\n';
    s += `        <traj ccw="0"><e t="line" p1="${f2(g.x0)};${f2(g.y0)}" p2="${f2(g.x1)};${f2(g.y1)}"/></traj>\n`;
    s += `        <prof ccw="0"><e t="line" p1="-1.5;${f2(y0)}" p2="1.5;${f2(y0)}"/><e t="line" p1="1.5;${f2(y0)}" p2="1.5;${f2(y0 + g.d)}"/><e t="line" p1="1.5;${f2(y0 + g.d)}" p2="-1.5;${f2(y0 + g.d)}"/><e t="line" p1="-1.5;${f2(y0 + g.d)}" p2="-1.5;${f2(y0)}"/></prof>\n`;
    s += '       </cut>\n';
  }
  return s + '      </cuts>\n';
}
function holesXml(p) {
  if (!p.holes.length) return '';
  let s = '      <holes>\n';
  for (const h of p.holes) {
    s += `       <h src="engine" x="${f2(h.x)}" y="${f2(h.y)}" z="${f2(h.z)}" dx="${f2(h.dx)}" dy="${f2(h.dy)}" dz="${f2(h.dz)}" d="${f2(h.d)}" depth="${f2(h.depth)}" mode="${h.mode}" fast="${h.fast}"/>\n`;
  }
  return s + '      </holes>\n';
}
function panelXml(p) {
  const pos = p.pos.split(';').map(Number), q = quatMat(p.quat);
  // мировые габариты: 8 вершин
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const i of [0, p.w]) for (const j of [0, p.h]) for (const k of [0, p.th]) {
    const v = mul3(q, [i, j, k]).map((c, n) => c + pos[n]);
    for (let n = 0; n < 3; n++) { mn[n] = Math.min(mn[n], v[n]); mx[n] = Math.max(mx[n], v[n]); }
  }
  const f = a => a.map(f2).join(';');
  let s = `    <node type="panel" uid="${p.uid || (p.uid = nextUid())}" name="${attr(p.name)}" artPos="1" desig="SHVG600.01.0${(panels.indexOf(p) + 1)}" ${V} pos="${p.pos}" quat="${p.quat}" gmin="0;0;0" gmax="${f2(p.w)};${f2(p.h)};${f2(p.th)}" gsize="${f2(p.w)};${f2(p.h)};${f2(p.th)}" gabmin="${f(mn)}" gabmax="${f(mx)}">\n`;
  s += `     <props>\n      <p n="UID" v="1"/>\n     </props>\n`;
  s += `     <panel thickness="${f2(p.th)}" front="0" tex="0" mat="${attr(p.mat)}" matWidth="0" matColor="${p.col}" highZ="${f2(p.th)}" lowZ="0" zthick="${f2(p.th)}">\n`;
  s += '      ' + contourXml(p.w, p.h).replace(/^\s*/, '') .replace(/      <contour/, '<contour') + '\n';
  // contour уже с отступом — поправим: заменим на прямой вызов
  s = s.replace(/ {6}<contour[\s\S]*?<\/contour>/, contourXml(p.w, p.h));
  if (p.butts.length) {
    s += '      <butts>\n';
    for (const e of p.butts) {
      const len = e % 2 === 0 ? p.w : p.h;
      s += `       <butt elem="${e}" mat="${attr(EDGE)}" matArt="${attr(EDGE_ART)}" thick="1" width="19" sign="${attr(EDGE_ART)}" allow="1" clip="1" over="0" cutIndex="-1" len="${f2(len)}"/>\n`;
    }
    s += '      </butts>\n';
  }
  s += groovesXml(p);
  s += holesXml(p);
  s += '     </panel>\n    </node>\n';
  return s;
}
function fastenerXml(fn) {
  const p = fn.pos.map(f2).join(';');
  let s = `       <node type="fastener" uid="${fn.uid}" name="${attr(fn.name)}" ${V} pos="${p}" quat="${QI}" gmin="-4;-4;-4" gmax="4;4;4" gsize="8;8;8" gabmin="${fn.pos.map(v => f2(v - 4)).join(';')}" gabmax="${fn.pos.map(v => f2(v + 4)).join(';')}">\n`;
  s += '        <fast datum="1">\n         <holes>\n';
  for (const h of fn.holes) {
    s += `          <h src="furn" x="${f2(h.p[0])}" y="${f2(h.p[1])}" z="${f2(h.p[2])}" dx="${f2(h.dir[0])}" dy="${f2(h.dir[1])}" dz="${f2(h.dir[2])}" d="${f2(h.d)}" depth="${f2(h.depth)}" mode="${h.mode}"/>\n`;
  }
  s += '         </holes>\n        </fast>\n       </node>\n';
  return s;
}

let xml = '<?xml version="1.0" encoding="windows-1251"?>\n';
xml += `<bazis ver="2.0">\n<article name="ШВГ 600x1200x530" code="SHVG600" order="SHVG600" shortSign="ШВГ600" fileType="1"/>\n`;
let panelsXml = '';
for (const p of panels) panelsXml += panelXml(p);
const gmn = ['0;0;0', '0;600;0'];
xml += ` <node type="model" uid="1" name="Модель" desig="SHVG600.00.00" visible="1" asmUnit="1" pos="0;0;0" quat="0;0;0;1" gmin="0;0;0" gmax="600;1200;548" gsize="600;1200;548" gabmin="0;0;0" gabmax="600;1200;548" color="536870911" cutting="1" docs="1" estimate="1" inspect="1">\n`;
xml += '  <children>\n';
xml += `   <node type="block" uid="2" name="ШВГ 600x1200x530" artPos="1" desig="SHVG600.01.00" visible="1" asmUnit="1" salonType="0" pos="0;0;0" quat="0;0;0;1" gmin="0;0;0" gmax="600;1200;548" gsize="600;1200;548" gabmin="0;0;0" gabmax="600;1200;548" color="536870911" cutting="1" docs="1" estimate="1" inspect="1">\n`;
xml += '    <children>\n';
xml += panelsXml;
for (const [nm, list] of fblocksData) {
  const fuid = nextUid();
  xml += `    <node type="block" uid="${fuid}" name="${attr(nm)}" visible="1" salonType="0" pos="0;0;0" quat="0;0;0;1" gmin="-10;-10;-40" gmax="610;1210;560" gsize="620;1220;600" gabmin="-10;-10;-40" gabmax="610;1210;560" color="536870911" cutting="1" docs="1" estimate="1" inspect="1">\n`;
  xml += '     <children>\n';
  for (const fn of list) xml += fastenerXml(fn);
  xml += '     </children>\n    </node>\n';
}
xml += '    </children>\n   </node>\n';
xml += '  </children>\n </node>\n</bazis>\n';
const stats = `stats: nodes=?, panels=${panels.length}, fasteners=${fblocksData.reduce((s, [, l]) => s + l.length, 0)}`;
console.error(stats);

// ---------- cp1251 ----------
const CP1251_EXTRA = { 'Ё': 0xA8, 'ё': 0xB8, '№': 0xB9, '«': 0xAB, '»': 0xBB, '—': 0x97, '–': 0x96, '°': 0xB0, '’': 0x92 };
function cp1251(str) {
  const out = [];
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c < 128) out.push(c);
    else if (c >= 0x410 && c <= 0x44F) out.push(c - 0x410 + 0xC0);
    else if (CP1251_EXTRA[ch] !== undefined) out.push(CP1251_EXTRA[ch]);
    else out.push(0x3F);
  }
  return Buffer.from(out);
}
fs.writeFileSync('tools/tmp-shvg.model.xml', xml, 'latin1');
const b64 = cp1251(xml).toString('base64');

if (process.argv.includes('--insert')) {
  const r = await fetch('http://127.0.0.1:8766/call', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'import_model_xml', args: { b64 } }),
  }).then(r => r.json());
  console.log('insert:', JSON.stringify(r).slice(0, 400));
} else {
  console.log('b64 length:', b64.length, '(файл: tools/tmp-shvg.model.xml)');
}
