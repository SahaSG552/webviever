// ui.js — панель выгрузки чертежей: настройки формата, предпросмотр, сохранение PDF/SVG.
//
// Модуль самодостаточен: модель и снимок 3D-сцены передаёт вызывающий код
// (в приложении — window.__viewer.model и window.__viewer.snapshot()).

import { icon } from '../ui/design/icons.js';
import { buildDrawing, drawingFileName, renderSvg, DEFAULT_FORMAT, mergeFormat, PAPER } from './index.js';
// pdf.js (pdf-lib + fontkit) грузится лениво — не тянем ~600 КБ в основной бандл

const LS = 'bv.drawfmt.v1';

function loadFormat() {
  try {
    const s = JSON.parse(localStorage.getItem(LS));
    if (s && typeof s === 'object') return mergeFormat(DEFAULT_FORMAT, s);
  } catch (e) { /* пусто */ }
  return mergeFormat(DEFAULT_FORMAT, {});
}

function saveFormat(f) {
  try { localStorage.setItem(LS, JSON.stringify(f)); } catch (e) { /* пусто */ }
}

const CSS = `
@font-face{font-family:'JetBrains Mono';src:url('/fonts/JetBrainsMono-Regular.ttf') format('truetype');font-weight:400;font-display:swap}
@font-face{font-family:'JetBrains Mono';src:url('/fonts/JetBrainsMono-Medium.ttf') format('truetype');font-weight:500;font-display:swap}
@font-face{font-family:'Roboto Mono';src:url('/fonts/RobotoMono.ttf') format('truetype');font-weight:400 700;font-display:swap}
@font-face{font-family:'GOST 2.304-81 Type A';src:url('/fonts/GOST2.304-81TypeA-Regular.ttf') format('truetype');font-weight:400 700;font-display:swap}
.bv-draw{position:fixed;z-index:60;top:60px;right:24px;width:520px;max-height:calc(100vh - 90px);
  display:flex;flex-direction:column;background:var(--rcad-panel,#20242b);border:1px solid var(--rcad-border,#333c48);
  border-radius:8px;box-shadow:var(--rcad-shadow,0 6px 24px rgba(0,0,0,.5));font:12px var(--rcad-font-ui,system-ui);color:var(--rcad-ink,#e8eef6)}
.bv-draw h3{margin:0;padding:8px 10px;font-size:13px;font-weight:600;border-bottom:1px solid var(--rcad-border,#333c48);
  display:flex;align-items:center;gap:8px}
.bv-draw h3 button{margin-left:auto;background:none;border:none;color:var(--rcad-fg-dim,#9aa4b2);cursor:pointer;font-size:15px;line-height:1}
.bv-draw .body{padding:10px;display:flex;flex-direction:column;gap:8px;overflow:auto}
.bv-draw .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.bv-draw label{display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap}
.bv-draw select,.bv-draw input[type=number]{background:var(--rcad-canvas,#10141a);color:inherit;border:1px solid var(--rcad-border,#333c48);
  border-radius:5px;padding:3px 5px;font:inherit}
.bv-draw input[type=number]{width:52px}
.bv-draw .acts{display:flex;gap:6px;flex-wrap:wrap}
.bv-draw .acts button{background:var(--rcad-canvas,#10141a);color:inherit;border:1px solid var(--rcad-border,#333c48);
  border-radius:5px;padding:5px 9px;cursor:pointer;font:inherit}
.bv-draw .acts button:hover{border-color:var(--rcad-accent,#ff4d52)}
.bv-draw .acts button.primary{background:var(--rcad-accent,#ff4d52);border-color:transparent;color:#fff}
.bv-draw .stat{color:var(--rcad-fg-dim,#9aa4b2)}
.bv-draw .prev{flex:1;min-height:220px;overflow:auto;background:#fff;border:1px solid var(--rcad-border,#333c48);border-radius:6px;padding:6px}
.bv-draw .prev svg{width:100%;height:auto;display:block}
.bv-draw .nav{display:flex;align-items:center;gap:6px;justify-content:center}
`;

let styleAdded = false;
function ensureStyle() {
  if (styleAdded) return;
  styleAdded = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
}

let fontCache = null;
async function loadFonts() {
  if (fontCache) return fontCache;
  const grab = async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error('шрифт не загружен: ' + url);
    return new Uint8Array(await r.arrayBuffer());
  };
  const [regular, medium] = await Promise.all([
    grab('fonts/Roboto_400Regular.ttf').catch(() => null),
    grab('fonts/Roboto_500Medium.ttf').catch(() => null)
  ]);
  if (!regular && !medium) throw new Error('шрифты Roboto не найдены (public/fonts)');
  const loadPair = async (fontUrl, boldUrl = fontUrl) => {
    const [font, fontBold] = await Promise.all([grab(fontUrl), grab(boldUrl)]);
    return { font, fontBold };
  };
  const fonts = { roboto: { font: regular || medium, fontBold: medium || regular } };
  const entries = await Promise.all([
    ['jetbrains', 'fonts/JetBrainsMono-Regular.ttf', 'fonts/JetBrainsMono-Medium.ttf'],
    ['gost', 'fonts/GOST2.304-81TypeA-Regular.ttf', 'fonts/GOST2.304-81TypeA-Regular.ttf'],
    ['robotomono', 'fonts/RobotoMono.ttf', 'fonts/RobotoMono.ttf']
  ].map(async ([name, normal, bold]) => {
    try { return [name, await loadPair(normal, bold)]; } catch { return [name, fonts.roboto]; }
  }));
  for (const [name, pair] of entries) fonts[name] = pair;
  fontCache = { ...fonts.roboto, fonts };
  return fontCache;
}

function download(data, mime, name) {
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * Открыть панель выгрузки чертежей.
 * @param {object} opts {model, snapshot: () => dataURL, onStat: (msg)=>}
 */
export function openDrawings(opts) {
  ensureStyle();
  document.getElementById('bv-draw')?.remove();

  const wrap = document.createElement('div');
  wrap.id = 'bv-draw';
  wrap.className = 'bv-draw';
  document.body.appendChild(wrap);

  const fmt = loadFormat();
  let doc = null;
  let cur = 0;
  let buildSeq = 0;
  const brepMeshes = new Map();

  wrap.innerHTML = `
    <h3>Выгрузка чертежей <button data-a="close" title="Закрыть" aria-label="Закрыть">${icon('close', { size: 14 })}</button></h3>
    <div class="body">
      <div class="row">
        <label>Бумага <select data-k="paper">
          ${Object.keys(PAPER).map(k => `<option value="${k}"${k === fmt.paper ? ' selected' : ''}>${k}</option>`).join('')}
        </select></label>
        <label><input type="checkbox" data-k="orientation" ${fmt.orientation === 'landscape' ? 'checked' : ''}> альбомная</label>
        <label><input type="checkbox" data-k="detail.twoSided" ${fmt.detail.twoSided ? 'checked' : ''}> обе стороны на листе</label>
        <label>Отступ <input type="number" min="2" max="20" step="1" data-k="detail.gutter" value="${fmt.detail.gutter}"></label>
      </div>
      <div class="row">
        <label><input type="checkbox" data-k="title.enabled" ${fmt.title.enabled ? 'checked' : ''}> титульный лист</label>
        <label><input type="checkbox" data-k="spec.enabled" ${fmt.spec.enabled ? 'checked' : ''}> спецификация</label>
        <label><input type="checkbox" data-k="detail.dims" ${fmt.detail.dims ? 'checked' : ''}> размеры</label>
        <label><input type="checkbox" data-k="detail.holeTable" ${fmt.detail.holeTable ? 'checked' : ''}> таблица сверления</label>
      </div>
      <div class="row">
        <label><input type="checkbox" data-k="title.positions" ${fmt.title.positions ? 'checked' : ''}> позиции на титуле</label>
        <label>Выноски <select data-k="title.callouts">
          <option value="local"${fmt.title.callouts === 'local' ? ' selected' : ''}>у детали</option>
          <option value="ring"${fmt.title.callouts === 'ring' ? ' selected' : ''}>по кольцу</option>
        </select></label>
        <label><input type="checkbox" data-k="detail.blankView" ${fmt.detail.blankView ? 'checked' : ''}> заготовка</label>
        <label><input type="checkbox" data-k="detail.grooves" ${fmt.detail.grooves ? 'checked' : ''}> пазы</label>
      </div>
      <div class="row">
        <label><input type="checkbox" data-k="title.blocks" ${fmt.title.blocks ? 'checked' : ''}> схемы сборок блоков</label>
        <label>Уровень блоков <select data-k="title.blockDepth">
          <option value="auto"${String(fmt.title.blockDepth) === 'auto' ? ' selected' : ''}>авто</option>
          <option value="1"${String(fmt.title.blockDepth) === '1' ? ' selected' : ''}>1</option>
          <option value="2"${String(fmt.title.blockDepth) === '2' ? ' selected' : ''}>2</option>
          <option value="3"${String(fmt.title.blockDepth) === '3' ? ' selected' : ''}>3</option>
        </select></label>
        <label>Титульный лист <select data-k="title.mode">
          <option value="blocks"${fmt.title.mode !== 'single' ? ' selected' : ''}>общий вид + сборки</option>
          <option value="single"${fmt.title.mode === 'single' ? ' selected' : ''}>один лист</option>
        </select></label>
        <label><input type="checkbox" data-k="detail.edges" ${fmt.detail.edges ? 'checked' : ''}> кромки</label>
      </div>
      <div class="row">
        <label><input type="checkbox" data-k="detail.grain" ${fmt.detail.grain ? 'checked' : ''}> текстура</label>
        <label><input type="checkbox" data-k="spec.blocks" ${fmt.spec.blocks !== false ? 'checked' : ''}> спецификация по блокам</label>
        <label><input type="checkbox" data-k="profiles.enabled" ${fmt.profiles && fmt.profiles.enabled ? 'checked' : ''}> чертежи профилей</label>
      </div>
      <div class="acts">
        <button data-a="pdf" class="primary">Сохранить PDF</button>
        <button data-a="svg">Сохранить SVG (лист)</button>
        <button data-a="svgall">Сохранить все SVG</button>
        <button data-a="editor" title="Визуальный редактор компоновки: контейнеры элементов, таблицы, выноски, ЛСК">Редактор компоновки</button>
        <button data-a="rebuild">Пересобрать</button>
      </div>
      <div class="stat" data-a="stat"></div>
      <div class="nav"><button data-a="prev" aria-label="Предыдущая страница">${icon('chevronLeft', { size: 14 })}</button><span data-a="page"></span><button data-a="next" aria-label="Следующая страница">${icon('chevronRight', { size: 14 })}</button></div>
      <div class="prev" data-a="preview"></div>
    </div>`;

  const stat = wrap.querySelector('[data-a=stat]');
  const prevBox = wrap.querySelector('[data-a=preview]');
  const pageLabel = wrap.querySelector('[data-a=page]');

  const setPath = (obj, path, val) => {
    const parts = path.split('.');
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
  };

  function readControls() {
    wrap.querySelectorAll('[data-k]').forEach(el => {
      const path = el.dataset.k;
      let val;
      if (el.type === 'checkbox') val = el.checked;
      else if (el.type === 'number') val = Number(el.value);
      else val = el.value;
      if (path === 'orientation') val = val ? 'landscape' : 'portrait';
      if (path === 'title.blockDepth' && val !== 'auto') val = Number(val);
      setPath(fmt, path, val);
    });
    saveFormat(fmt);
  }

  function build() {
    if (!opts.model) { stat.textContent = 'Нет загруженной модели'; return; }
    const seq = ++buildSeq;
    const t0 = performance.now();
    const preview = (fmt.title.enabled && fmt.title.perspective && opts.snapshot)
      ? opts.snapshot(1400, 1000) : null;
    const selectedMesh = fmt.title.perspective && fmt.title.enabled ? brepMeshes : null;
    doc = buildDrawing(opts.model, fmt, { preview, brepMeshes: selectedMesh });
    const ms = Math.round(performance.now() - t0);
    stat.textContent = `Листов: ${doc.sheets.length} · позиций: ${doc.doc.parts.length} · сборка ${ms} мс`;
    cur = 0;
    show();
    if (fmt.title.enabled && fmt.title.perspective && opts.model && opts.buildPanelMesh) {
      stat.textContent = 'Строю точную BREP-перспективу…';
      buildBrepPerspective(seq);
    }
  }

  async function buildBrepPerspective(seq) {
    const meshes = brepMeshes;
    const errors = [];
    const nodes = [];
    const walk = n => { if (n && n.panel && n.panel.contour) nodes.push(n); for (const c of n?.children || []) walk(c); };
    walk(opts.model.root);
    const operationNodes = nodes.filter(n => (n.panel.holes || []).length || (n.panel.cuts || []).length);
    for (let i = 0; i < operationNodes.length; i++) {
      const node = operationNodes[i];
      if (seq !== buildSeq) return;
      if (meshes.has(String(node.uid))) continue;
      stat.textContent = `Точная BREP-перспектива: ${i + 1}/${operationNodes.length} панелей с обработками…`;
      try {
        const panel = opts.panelForBuild ? opts.panelForBuild(node) : node.panel;
        const result = await opts.buildPanelMesh(panel);
        meshes.set(String(node.uid), { verts: result.verts, tris: result.tris });
        if ((result.holeFails || []).length || (result.cutFails || []).length) {
          errors.push(`${node.artPos || node.name || node.uid}: ${(result.holeFails || []).length} отв., ${(result.cutFails || []).length} паз.`);
        }
      } catch (e) { errors.push(`${node.artPos || node.name || node.uid}: ${e.message}`); }
    }
    if (seq !== buildSeq) return;
    doc = buildDrawing(opts.model, fmt, { brepMeshes });
    cur = Math.min(cur, doc.sheets.length - 1);
    stat.textContent = `Точная BREP-перспектива: ${meshes.size}/${operationNodes.length} панелей с обработками` +
      (errors.length ? ` · ошибок ${errors.length} (см. консоль)` : ' · вычитания отверстий и пазов включены');
    if (errors.length) console.warn('[draw] BREP-перспектива: не все панели построены', errors);
    show();
  }

  function show() {
    if (!doc || !doc.sheets.length) { prevBox.innerHTML = ''; pageLabel.textContent = ''; return; }
    cur = (cur + doc.sheets.length) % doc.sheets.length;
    const sh = doc.sheets[cur];
    prevBox.innerHTML = renderSvg(sh, { font: fmt.text.font });
    pageLabel.textContent = `Лист ${cur + 1} из ${doc.sheets.length} · ${sh.name}`;
  }

  wrap.querySelector('h3 button').onclick = () => wrap.remove();
  wrap.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => { readControls(); build(); }));
  wrap.querySelector('[data-a=rebuild]').onclick = () => { readControls(); build(); };
  wrap.querySelector('[data-a=editor]').onclick = () => {
    // настройки текущей панели подставляем в редактор компоновки
    readControls();
    try {
      localStorage.setItem('bv.drawfmt.editor.seed.v1', JSON.stringify(fmt));
      // имя модели — чтобы редактор открылся сразу с чертёжом, а не пустым
      const fname = (opts.model && opts.model.file) || '';
      if (fname) localStorage.setItem('bv.drawfmt.editor.model', fname);
    } catch (e) { /* пусто */ }
    // абсолютный URL от базовой: приложение может отдаваться из подкаталога
    let url;
    try { url = new URL('draw-editor.html', document.baseURI).href; }
    catch (e) { url = 'draw-editor.html'; }
    const w = window.open(url, 'bv-draw-layout-editor');
    if (w) {
      // Передаём уже разобранную открытую модель напрямую: локальный файл
      // не обязан существовать ни в /samples, ни быть доступным через Vite /@fs.
      const payload = { type: 'bv-draw-editor-model', model: opts.model, name: fname || opts.model?.article?.name || 'Открытая модель' };
      let acknowledged = false;
      const onReady = event => {
        if (event.origin !== location.origin || event.source !== w || event.data?.type !== 'bv-draw-editor-ready') return;
        acknowledged = true;
        try { w.postMessage(payload, location.origin); } catch (e) { /* окно закрыто */ }
      };
      const onReceived = event => {
        if (event.origin !== location.origin || event.source !== w || event.data?.type !== 'bv-draw-editor-model-received') return;
        acknowledged = true;
        window.removeEventListener('message', onReady);
        window.removeEventListener('message', onReceived);
      };
      window.addEventListener('message', onReady);
      window.addEventListener('message', onReceived);
      // Handshake гарантирует передачу после установки слушателя в редакторе;
      // повторяем до подтверждения для уже открытого именованного окна.
      let attempts = 0;
      const send = () => {
        if (acknowledged || w.closed || attempts++ >= 30) {
          window.removeEventListener('message', onReady);
          window.removeEventListener('message', onReceived);
          return;
        }
        try { w.postMessage(payload, location.origin); } catch (e) { /* повтор */ }
        setTimeout(send, 250);
      };
      send();
    } else {
      // всплывающее окно заблокировано — даём ссылку прямо в панели
      stat.textContent = 'Редактор компоновки: ';
      const a = document.createElement('a');
      a.href = url; a.target = '_blank';
      a.textContent = 'открыть редактор';
      stat.appendChild(a);
    }
  };
  wrap.querySelector('[data-a=prev]').onclick = () => { cur--; show(); };
  wrap.querySelector('[data-a=next]').onclick = () => { cur++; show(); };
  wrap.querySelector('[data-a=svg]').onclick = () => {
    if (!doc) return;
    const sh = doc.sheets[cur];
    download(renderSvg(sh, { font: fmt.text.font }), 'image/svg+xml', `${drawingFileName(doc.doc)}_${String(cur + 1).padStart(2, '0')}_${sh.kind}.svg`);
  };
  wrap.querySelector('[data-a=svgall]').onclick = () => {
    if (!doc) return;
    doc.sheets.forEach((sh, i) => {
      setTimeout(() => download(renderSvg(sh, { font: fmt.text.font }), 'image/svg+xml',
        `${drawingFileName(doc.doc)}_${String(i + 1).padStart(2, '0')}_${sh.kind}.svg`), i * 250);
    });
  };
  wrap.querySelector('[data-a=pdf]').onclick = async () => {
    if (!doc) return;
    stat.textContent = 'Готовим PDF…';
    try {
      const { renderPdf } = await import('./pdf.js');
      const { font, fontBold, fonts } = await loadFonts();
      const bytes = await renderPdf(doc.sheets, { font, fontBold, fonts, fontFamily: fmt.text.font, title: drawingFileName(doc.doc) });
      download(bytes, 'application/pdf', drawingFileName(doc.doc) + '.pdf');
      stat.textContent = `PDF сохранён: ${doc.sheets.length} лист(ов), ${Math.round(bytes.length / 1024)} КБ`;
    } catch (e) {
      stat.textContent = 'PDF не собран: ' + e.message;
    }
  };

  build();
  return { close: () => wrap.remove(), rebuild: build, get doc() { return doc; } };
}
