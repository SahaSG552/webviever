// selpanel.js — панель «Выделение»: фильтр отбора узлов по критериям
// (материал, номера позиций, признаки детали, кромки, фурнитура…).
// Логика отбора — src/selfilter.js (чистая, тестируемая); здесь только DOM.
// Группы: внутри — ИЛИ, между группами — И. Кнопка «Выделить» применяет.

import { ENTITY_KINDS } from './ops/kinds.js';
import { parsePosSpec, collectFilterValues, applySelectionFilter } from './selfilter.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const TEX_OPTS = [
  [0, 'По умолчанию'], [1, 'Горизонтально'], [2, 'Вертикально'], [3, 'Произвольно'],
];
const FEATURES = [
  ['nonRect', 'Непрямоугольные'],
  ['cutouts', 'С вырезами'],
  ['holes', 'С отверстиями'],
  ['withFast', 'С фурнитурой (присадка по крепежу)'],
  ['edgeClip', 'Кромка с подрезкой'],
];

export function createSelPanel({ getRoot, getPosByUid, applySelect }) {
  const root = el('div', 'selpanel');
  const targetSel = el('select', 'nin selpanel-target');
  targetSel.innerHTML = '<option value="panel">Панели</option><option value="fastener">Фурнитура</option>';

  const posInput = el('input', 'nin selpanel-pos');
  posInput.type = 'text';
  posInput.placeholder = '10-15, 20 21';
  posInput.title = 'Номера позиций: диапазон 10-15 или список 10 12 15';

  const addChk = el('input'); addChk.type = 'checkbox'; addChk.className = 'selpanel-add';
  const count = el('span', 'selpanel-count');
  const applyBtn = el('button', 'selpanel-btn', 'Выделить'); applyBtn.type = 'button';
  const resetBtn = el('button', 'selpanel-btn', 'Сбросить'); resetBtn.type = 'button';

  const groupsBox = el('div', 'selpanel-groups');

  const chkGroup = (title, forTarget, items) => {
    const fs = el('fieldset', 'selpanel-gr');
    fs.dataset.for = forTarget;
    fs.append(el('legend', null, title));
    if (!items.length) fs.append(el('div', 'selpanel-empty', 'нет в модели'));
    for (const [value, label] of items) {
      const lab = el('label', 'selpanel-chk');
      const cb = el('input'); cb.type = 'checkbox'; cb.value = String(value);
      cb.dataset.value = String(value);
      lab.append(cb, document.createTextNode(' ' + label));
      fs.append(lab);
    }
    groupsBox.append(fs);
    return fs;
  };
  const checkedVals = (fs) => new Set(
    [...fs.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.dataset.value));

  let groupEls = {};
  function renderValues() {
    groupsBox.replaceChildren();
    const model = getRoot();
    const vals = model ? collectFilterValues(model) : { materials: [], edgeMats: [], fastLabels: [], thicknesses: [], grooveKinds: [] };
    const fs = {
      materials: chkGroup('Материал панели', 'panel', vals.materials.map((m) => [m, m])),
      thicknesses: chkGroup('Толщина, мм', 'panel', vals.thicknesses.map((t) => [t, String(t)])),
      tex: chkGroup('Текстура', 'panel', TEX_OPTS),
      features: chkGroup('Признаки детали', 'panel', FEATURES),
      grooves: chkGroup('Пазы', 'panel', vals.grooveKinds.map((k) => [k, (ENTITY_KINDS[k] || {}).title || k])),
      edges: chkGroup('Кромки по материалу', 'panel', vals.edgeMats.map((m) => [m, m])),
      fastKinds: chkGroup('Фурнитура на панели', 'panel', vals.fastLabels.map((m) => [m, m])),
      fastener: chkGroup('Фурнитура', 'fastener', vals.fastLabels.map((m) => [m, m])),
    };
    // pos separate input fieldset for panel target
    const posFs = el('fieldset', 'selpanel-gr'); posFs.dataset.for = 'panel';
    posFs.append(el('legend', null, 'Номера позиций'));
    posFs.append(posInput);
    groupsBox.prepend(posFs);
    groupEls = fs;
    syncTarget();
  }

  function syncTarget() {
    const t = targetSel.value;
    let any = false;
    for (const fs of groupsBox.querySelectorAll('fieldset[data-for]')) {
      const show = fs.dataset.for === t;
      fs.style.display = show ? '' : 'none';
      if (show) any = true;
    }
    if (!any) count.textContent = '';
  }

  function readFilter() {
    const target = targetSel.value;
    const f = { target };
    if (target === 'panel') {
      const pos = parsePosSpec(posInput.value);
      f.pos = pos.size ? pos : null;
      f.materials = checkedVals(groupEls.materials);
      f.thicknesses = new Set([...checkedVals(groupEls.thicknesses)].map(Number));
      f.tex = new Set([...checkedVals(groupEls.tex)].map(Number));
      const feats = checkedVals(groupEls.features);
      f.nonRect = feats.has('nonRect'); f.cutouts = feats.has('cutouts');
      f.holes = feats.has('holes'); f.withFast = feats.has('withFast'); f.edgeClip = feats.has('edgeClip');
      f.grooves = checkedVals(groupEls.grooves);
      f.edges = checkedVals(groupEls.edges);
      f.fastKinds = checkedVals(groupEls.fastKinds);
    } else {
      f.fastKinds = checkedVals(groupEls.fastener);
    }
    return f;
  }

  applyBtn.addEventListener('click', () => {
    const model = getRoot();
    if (!model) { count.textContent = 'модель не загружена'; return; }
    const uids = applySelectionFilter(model, readFilter(), { posByUid: getPosByUid() });
    applySelect(uids, !!addChk.checked);
    count.textContent = uids.length ? `выделено: ${uids.length}` : 'ничего не найдено';
  });
  resetBtn.addEventListener('click', () => {
    posInput.value = '';
    root.querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = false; });
    count.textContent = '';
  });
  targetSel.addEventListener('change', syncTarget);

  const head = el('div', 'selpanel-head');
  head.append(el('span', null, 'Объекты:'), targetSel);
  const foot = el('div', 'selpanel-foot');
  const addLab = el('label', 'selpanel-chk');
  addLab.append(addChk, document.createTextNode(' добавлять к текущему выделению'));
  foot.append(applyBtn, resetBtn, count);
  const foot2 = el('div', 'selpanel-foot');
  foot2.append(addLab);
  root.append(head, groupsBox, foot2, foot);
  renderValues();
  return { el: root, refresh: renderValues };
}
