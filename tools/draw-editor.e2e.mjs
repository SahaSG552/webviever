/**
 * Проверка страницы-редактора компоновки чертежа.
 *
 *   node tools/draw-editor.e2e.mjs [url]
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || process.env.SKETCH_URL || 'http://localhost:5173/draw-editor.html';
const OUT = join(ROOT, 'dev', 'preview');
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('не найден Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftswiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

await page.goto(URL_, { waitUntil: 'load' });
await page.waitForTimeout(800);
const layoutApiAvailable = await page.evaluate(async () => {
  const r = await fetch('/api/draw-layout');
  return r.status !== 404;
});
const baselineFormat = layoutApiAvailable ? await page.evaluate(async () => {
  const r = await fetch('/api/draw-layout', { cache: 'no-store' });
  return r.ok ? r.json() : null;
}) : null;

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) fails.push(msg); };

// 1. страница открылась
ok(await page.locator('#cats .cat').count() > 0, 'категории настроек отрисованы');
ok(await page.locator('#cats .cat').count() >= 4, `общих категорий: ${await page.locator('#cats .cat').count()}`);
ok(await page.locator('#diff').isHidden(), 'список отличий убран из интерфейса');

// 1a. общий хром вьювера, а не отдельная стилистика
const chrome = await page.evaluate(() => ({
  font: getComputedStyle(document.body).fontFamily,
  size: getComputedStyle(document.body).fontSize,
  header: Math.round(document.querySelector('.de-top').getBoundingClientRect().height),
  iconButtons: document.querySelectorAll('.de-top .de-btn.icon svg').length,
  cats: document.querySelectorAll('#cats .cat').length,
  chevrons: document.querySelectorAll('#cats .cat-trigger .cat-chev svg').length,
  zoomIcons: document.querySelectorAll('#zoomIn svg, #zoomOut svg').length,
  buttonH: Math.round(document.querySelector('.de-top .de-btn').getBoundingClientRect().height),
}));
ok(chrome.font.includes('Roboto') && chrome.size === '12px', 'шрифт — общий Roboto 12px');
ok(chrome.header === 44 && chrome.buttonH === 28, 'шапка и кнопки — метрики основного вьювера');
ok(chrome.iconButtons >= 6, `второстепенные действия — иконки: ${chrome.iconButtons}`);
ok(chrome.chevrons === chrome.cats, 'у категорий — иконка-шеврон, а не текстовый символ');
ok(chrome.zoomIcons === 2, 'масштаб листа — иконки zoomIn/zoomOut');

// 2. образец загрузился
await page.selectOption('#sample', 'MEBCOM1221.model.xml');
await page.click('#loadSample');
await page.waitForTimeout(2500);
const pageText = await page.locator('#page').innerText();
ok(/Поз/.test(pageText), 'модель загрузилась: ' + pageText);

// 2b. кнопки листания не смещаются при смене подписи листа
{
  const navX = [];
  for (let i = 0; i < 3; i++) {
    navX.push((await page.locator('#next').boundingBox()).x);
    await page.locator('#next').click();
    await page.waitForTimeout(120);
  }
  ok(new Set(navX.map(x => x.toFixed(1))).size === 1, 'кнопка «следующий лист» остаётся на месте при листании');
  for (let i = 0; i < 3; i++) { await page.locator('#prev').click(); await page.waitForTimeout(100); }
}

// 3. предпросмотр есть
ok(await page.locator('#paper svg').count() > 0, 'лист отрисован в предпросмотре');
const boxes = await page.locator('#paper .ov .box').count();
ok(boxes > 0, `контейнеров на листе: ${boxes}`);
ok(await page.locator('#fitPage, #fitWidth, #pan').count() === 3, 'есть навигация: вписать лист, по ширине и панорамирование');
const fitInfo = await page.evaluate(() => {
  const pr = document.querySelector('section.preview').getBoundingClientRect();
  const bar = document.querySelector('.sheetbar').getBoundingClientRect();
  const pa = document.querySelector('#paper').getBoundingClientRect();
  const aw = pr.width - 24, ah = pr.height - bar.height - 24;
  return { ratio: Math.max(pa.width / aw, pa.height / ah), zoom: Number(document.querySelector('#zoom').value) };
});
ok(fitInfo.ratio > 0.9, `лист вписан в свободную область (${Math.round(fitInfo.ratio * 100)}%)`);
const fitZoom = fitInfo.zoom;
await page.click('#fitWidth');
await page.waitForTimeout(120);
const widthInfo = await page.evaluate(() => {
  const pr = document.querySelector('section.preview').getBoundingClientRect();
  const pa = document.querySelector('#paper').getBoundingClientRect();
  return { ratio: pa.width / (pr.width - 24), zoom: Number(document.querySelector('#zoom').value) };
});
ok(widthInfo.ratio > 0.9 && widthInfo.zoom >= fitZoom, 'вписать по ширине использует ширину окна');
const previewBox = await page.locator('section.preview').boundingBox();
await page.mouse.move(previewBox.x + previewBox.width * 0.6, previewBox.y + previewBox.height * 0.6);
await page.mouse.wheel(0, -300);
await page.waitForTimeout(150);
ok(Number(await page.locator('#zoom').inputValue()) > widthInfo.zoom, 'колесо мыши зумирует лист');
await page.click('#fitPage');
await page.waitForTimeout(120);
await page.click('#pan');
ok(await page.locator('section.preview').evaluate(el => el.classList.contains('is-pan')), 'режим панорамирования включается');
await page.click('#pan');
ok(await page.locator('section.preview').evaluate(el => !el.classList.contains('is-pan')), 'режим панорамирования выключается');

ok(await page.locator('#layoutDesigner').isHidden(), 'отдельный мини-конструктор удалён');
const sheetCategory = page.locator('#cats .cat[data-cat="sheet"]');
if (!(await sheetCategory.evaluate(el => el.open))) await sheetCategory.locator('.cat-trigger').click();
await page.waitForTimeout(200);
ok(await sheetCategory.locator('.row[data-path="layout.mode"]').count() === 0, 'выбор отдельного движка компоновки удалён: лист всегда на flex-ячейках');
ok(await page.locator('#paper .flex-overlay .flex-hit-cell').count() >= 5, 'flex-ячейки интерактивны прямо на листе');
const firstCell = page.locator('#paper .flex-overlay .flex-hit-cell').first();
await firstCell.hover();
ok(await firstCell.evaluate(el => el.classList.contains('is-hovered')), 'ячейка подсвечивается при наведении');
const layoutTargetCell = page.locator('#paper .flex-hit-cell[data-cell-id="detail-view"]');
await (await layoutTargetCell.count() ? layoutTargetCell : firstCell).click();
ok(await page.locator('#layoutCellSettings .flex-cell-menu').isVisible(), 'выбор ячейки открывает её настройки в боковой панели');
ok(await page.locator('#layoutCellSettings .flex-cell-menu [data-setting="priority"]').count() === 1, 'приоритет доступен в боковой панели настроек ячейки');
ok(await page.locator('#paper .flex-cell-menu').count() === 0 && await page.locator('#paper .flex-library').count() === 0,
  'панель свойств и библиотека контента не перекрывают лист');
ok(await page.locator('#layoutCellSettings [data-margin="top"]').count() === 1,
  'для контента доступны отдельные отступы ячейки по четырём сторонам');
ok(await page.locator('#layoutCellSettings .flex-cell-menu button[title^="Разделить"]').count() === 2, 'меню позволяет разделить ячейку по горизонтали и вертикали');
const headerCell = page.locator('#paper .flex-hit-cell[data-cell-id="detail-header"]');
if (await headerCell.count()) {
  await headerCell.click();
  const headerSettings = page.locator('#layoutCellSettings');
  ok(await headerSettings.locator('[data-content-setting="header.orderOverride"]').count() === 0,
    'название заказа не вводится вручную — оно берётся из параметров изделия');
  ok(await headerSettings.locator('[data-content-setting="header.fields.title"]').count() === 1,
    'наполнение шапки редактируется из параметров её контента');
  await headerSettings.locator('[data-content-setting="header.fields.title"]').uncheck();
  await page.waitForTimeout(200);
  ok(await headerSettings.locator('.flex-more-settings').evaluate(el => el.open),
    'меню параметров контента остаётся раскрытым после изменения настройки');
  await headerSettings.locator('[data-content-setting="header.fields.title"]').check();
  await page.waitForTimeout(180);
} else ok(false, 'ячейка шапки доступна на листе детали');
const library = page.locator('#layoutLibrary .flex-library');
ok(await page.locator('#layoutLibrary').isVisible(), 'библиотека незанятого контента находится в боковой панели');
const cellCountBeforeSplit = await page.locator('#paper .flex-overlay .flex-hit-cell').count();
await page.locator('#layoutCellSettings .flex-cell-menu button[title="Разделить вертикально: левая и правая ячейки"]').click();
await page.waitForTimeout(120);
ok(await page.locator('#paper .flex-overlay .flex-hit-cell').count() === cellCountBeforeSplit + 1, 'разделение создаёт новую ячейку на листе');
ok(await page.locator('#paper .flex-overlay .flex-divider').count() >= 1, 'между flex-ячейками виден перетаскиваемый разделитель');
const freeChip = page.locator('#layoutLibrary .flex-library-item').first();
const initialEmptyCell = page.locator('#paper .flex-hit-cell.is-empty.is-selected');
if (await freeChip.count() && await initialEmptyCell.count()) {
  await freeChip.dragTo(initialEmptyCell);
  await page.waitForTimeout(120);
  ok(await page.locator('#paper .flex-hit-cell.has-content').count() > 0, 'контент из библиотеки назначается ячейке листа');
} else ok(await page.locator('#layoutLibrary .hint').count() === 1, 'библиотека показывает, что обязательный контент уже размещён');
const divider = page.locator('#paper .flex-divider.is-vertical').last();
const dividerBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2') || '{}').layout?.templates?.detail);
if (await divider.count()) {
  const db = await divider.boundingBox();
  const dragX = db.x + db.width / 2, dragY = db.y + db.height / 2;
  await page.mouse.move(dragX, dragY);
  await page.mouse.down(); await page.mouse.move(dragX + 25, dragY, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(180);
  const dividerAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2') || '{}').layout?.templates?.detail);
  ok(JSON.stringify(dividerBefore) !== JSON.stringify(dividerAfter), 'перетаскивание разделителя меняет flex-пропорции');
} else ok(false, 'разделитель доступен для изменения размера');
// 4. гамошка раскрывается
const firstCat = page.locator('#cats .cat').first();
if (!(await firstCat.evaluate(el => !!el.open))) await firstCat.locator('.cat-trigger').click();
await page.waitForTimeout(200);
ok(await firstCat.evaluate(el => !!el.open), 'гармошка раскрывается');

// 5. частные настройки контента живут в параметрах выделенной ячейки
const detailViewCell = page.locator('#paper .flex-hit-cell[data-cell-id="detail-view"]');
await detailViewCell.click();
await page.waitForTimeout(250);
const contentSettings = page.locator('#layoutCellSettings');
ok(await contentSettings.locator('[data-content-setting="detail.dimChainGap"]').count() === 1,
  'настройки размерных цепочек находятся в параметрах вида детали');
ok(await contentSettings.locator('[data-content-setting="layout.lsk.textSize"]').count() === 0,
  'знак ЛСК не дублируется в параметрах вида детали');
ok(await page.locator('#cats .cat[data-cat="dimensions"]').count() === 0
  && await page.locator('#cats .cat[data-cat="lsk"]').count() === 0,
  'частные настройки убраны из общих панелей');
const dimGap = contentSettings.locator('[data-content-setting="detail.dimChainGap"]');
await dimGap.focus();
await page.waitForTimeout(120);
const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bv-accent').trim());
ok(await page.locator(`#paper svg [data-tag="dimension"][stroke="${accent}"], #paper svg text[fill="${accent}"]`).count() > 0, 'фокус на настройке размера подсвечивает размерные элементы в листе');
await page.locator('#paper .flex-hit-cell[data-cell-id="detail-ops"]').click();
await page.waitForTimeout(250);
ok(await contentSettings.locator('[data-content-setting="layout.lsk.textSize"]').count() === 1,
  'настройки знака ЛСК находятся в параметрах таблицы операций');
ok(await contentSettings.locator('[data-content-setting="layout.lsk.arrow"]').count() === 1,
  'у знака ЛСК есть настройка размера стрелок');
ok(await contentSettings.locator('.row[data-path="layout.tables.ops.columns"]').count() === 1,
  'колонки таблицы операций остаются в её параметрах');
const lskSize = contentSettings.locator('[data-content-setting="layout.lsk.textSize"]');
const lskLabels = contentSettings.locator('[data-content-setting="layout.lsk.labels"]');
await lskLabels.check();
await lskSize.fill('3.1');
await lskSize.dispatchEvent('change');
await page.waitForTimeout(220);
ok(await page.locator('#layoutCellSettings .flex-cell-menu').isVisible(), 'параметры выделенного контента остаются открыты');
ok((await page.evaluate(() => JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2') || '{}').layout?.lsk?.textSize)) === 3.1, 'высота текста ЛСК сохранена отдельно');
if (layoutApiAvailable) {
  await page.waitForFunction(async () => {
    const r = await fetch('/api/draw-layout', { cache: 'no-store' });
    if (!r.ok) return false;
    const fmt = await r.json();
    return fmt.layout?.lsk?.textSize === 3.1;
  });
  ok(true, 'изменённая настройка сохранена в файл на сервере');
  await page.evaluate(async () => {
    const fmt = JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2'));
    fmt.layout.lsk.textSize = 2.4;
    localStorage.setItem('bv.drawfmt.editor.workspace.v2', JSON.stringify(fmt));
    localStorage.setItem('bv.drawfmt.v1', JSON.stringify(fmt));
  });
  await page.reload();
  await page.waitForTimeout(500);
  ok((await page.evaluate(() => JSON.parse(localStorage.getItem('bv.drawfmt.v1') || '{}').layout?.lsk?.textSize)) === 3.1, 'настройки из файла применены и в формат панели экспорта');
  await page.selectOption('#sample', 'MEBCOM1221.model.xml');
  await page.click('#loadSample');
  await page.waitForTimeout(1800);
}
ok((await page.locator('#paper svg text').allTextContents()).includes('ЛСК'), 'изменённый текстовый стиль ЛСК попал в предпросмотр');

// 7. все типы листов доступны для просмотра
await page.locator('#next').click();
await page.waitForTimeout(500);
ok(await page.locator('#sheetKind').innerText() !== '', 'переключение листов показывает тип листа');
await page.locator('#detailIndex').fill('2');
await page.locator('#detailIndex').dispatchEvent('change');
await page.waitForTimeout(400);
ok(/Поз/.test(await page.locator('#page').innerText()), 'переход к номеру детали работает');

// 8. legacy-редактора больше нет: все листы живут на flex-ячейках
ok(await page.locator('#cats .cat[data-cat="layout"]').count() === 0, 'категория legacy-контейнеров удалена');
ok(await page.locator('#containerSettings').count() === 0, 'панель legacy-контейнера удалена');
let foundOverview = false;
for (let i = 0; i < 55; i++) {
  if ((await page.locator('#sheetKind').innerText()).includes('overview')) { foundOverview = true; break; }
  await page.locator('#next').click();
  await page.waitForTimeout(80);
}
ok(foundOverview && await page.locator('#paper .flex-hit-cell[data-cell-id="overview-view"]').count() === 1,
  'общий вид управляется flex-ячейками');
// 3a. вид модели: орто-ракурсы и невидимые линии
const modelCat = page.locator('#cats .cat[data-cat="perspective"]');
ok((await modelCat.innerText()).includes('Вид модели'), 'категория называется «Вид модели», а не «Перспективный вид»');
if (!(await modelCat.evaluate(el => el.open))) await modelCat.locator('.cat-trigger').click();
await page.waitForTimeout(150);
const viewSelect = page.locator('#cats .row[data-path="title.view"] select');
ok(await viewSelect.count() === 1, 'есть выбор ракурса: 3/4, спереди, сзади, слева, справа');
const hiddenBox = page.locator('#cats .row[data-path="title.hiddenLines"] input');
ok(await hiddenBox.count() === 1 && await hiddenBox.isChecked(), 'невидимые линии показываются по умолчанию');
const grayLines = () => page.evaluate(() => document.querySelectorAll('#paper svg line[stroke="#c0c0c0"]').length);
const grayBefore = await grayLines();
ok(grayBefore > 0, `на виде есть невидимые рёбра: ${grayBefore}`);
await viewSelect.selectOption('front');
await page.waitForTimeout(650);
const frontLength = await page.locator('#paper svg').evaluate(el => el.innerHTML.length);
await viewSelect.selectOption('back');
await page.waitForTimeout(650);
const backLength = await page.locator('#paper svg').evaluate(el => el.innerHTML.length);
ok(frontLength > 0 && backLength > 0 && frontLength !== backLength, 'орто-ракурсы спереди и сзади строят разные проекции');
await hiddenBox.uncheck();
await page.waitForTimeout(650);
ok(await grayLines() === 0, 'без невидимых линий серые рёбра не выводятся');
ok(!(await page.locator('#paper svg').evaluate(el => el.textContent)).includes('невидимые рёбра — светло-серым'),
  'подпись под видом меняется при отключении невидимых линий');
await hiddenBox.check();
await viewSelect.selectOption('default');
await page.waitForTimeout(650);

// 3b. у каждой ячейки — свои параметры вида
const overviewView = page.locator('#paper .flex-hit-cell[data-cell-id="overview-view"]');
await overviewView.click();
await page.waitForTimeout(200);
await page.locator('#layoutCellSettings .flex-cell-menu button[title^="Разделить горизонтально"]').click();
await page.waitForTimeout(450);
await page.locator('#layoutCellSettings .flex-content-select').selectOption('view2');
await page.waitForTimeout(550);
const cellViewSettings = page.locator('#layoutCellSettings');
ok((await cellViewSettings.innerText()).includes('Вид изделия'), 'в параметрах ячейки есть настройки «Вид изделия»');
ok(await cellViewSettings.locator('[data-cell-view="view"]').count() === 1, 'у ячейки есть собственный выбор ракурса');
await cellViewSettings.locator('[data-cell-view="view"]').selectOption('front');
await page.waitForTimeout(900);
const perCell = await page.evaluate(() => {
  const saved = JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2') || '{}');
  const tree = saved.layout?.templates?.overview;
  const leaves = [];
  const walk = n => { if (Array.isArray(n?.children)) n.children.forEach(walk); else if (n) leaves.push(n); };
  walk(tree);
  const v1 = leaves.find(n => n.content === 'view');
  const v2 = leaves.find(n => n.content === 'view2');
  return {
    global: saved.title?.view,
    v1: v1?.view?.view ?? null,
    v2: v2?.view?.view ?? null,
    labels: [...document.querySelectorAll('#paper .flex-cell-label')].map(el => el.textContent)
  };
});
ok(perCell.v2 === 'front' && perCell.v1 !== 'front', 'ракурс сохраняется только у выбранной ячейки');
ok(perCell.labels.includes('Общий вид') && perCell.labels.includes('Вид модели 2'), 'на листе одновременно живут две ячейки вида');
// 9. таблица отличий удалена; изменения подсвечиваются в самих настройках.
ok(await page.locator('#diff').isHidden(), 'таблица отличий не отображается');
const changedRows = await page.locator('#cats .row.is-changed').count();
ok(changedRows > 0, `изменённые настройки подсвечены (${changedRows})`);

// 10. спецификация и схема сборки: таблица/вид реально принадлежат своим ячейкам
const gotoKind = async kind => {
  for (let i = 0; i < 70; i++) {
    if ((await page.locator('#sheetKind').innerText()).includes(kind)) return true;
    await page.locator('#next').click();
    await page.waitForTimeout(60);
  }
  return false;
};
const insideCell = async (textLocator, cellId) => {
  const cell = page.locator(`#paper .flex-hit-cell[data-cell-id="${cellId}"]`);
  if (!(await cell.count()) || !(await textLocator.count())) return false;
  const cb = await cell.boundingBox(), tb = await textLocator.boundingBox();
  if (!cb || !tb) return false;
  const pad = 3;
  return tb.x >= cb.x - pad && tb.y >= cb.y - pad
    && tb.x + tb.width <= cb.x + cb.width + pad && tb.y + tb.height <= cb.y + cb.height + pad;
};

if (await gotoKind('spec')) {
  await page.waitForTimeout(300);
  const specTitle = page.locator('#paper svg text', { hasText: 'Спецификация на панели' }).first();
  ok(await insideCell(specTitle, 'spec'), 'таблица спецификации находится внутри своей flex-ячейки');
  const specCell = page.locator('#paper .flex-hit-cell[data-cell-id="spec"]');
  await specCell.click();
  await page.locator('#layoutCellSettings .flex-cell-menu button[title="Разделить горизонтально: верхняя и нижняя ячейки"]').click();
  await page.waitForTimeout(250);
  ok(await page.locator('#paper .flex-hit-cell[data-cell-id="spec-a"]').count() === 1, 'ячейка спецификации разделяется на две');
  ok(await insideCell(page.locator('#paper svg text', { hasText: 'Спецификация на панели' }).first(), 'spec-a'),
    'после разделения таблица остаётся в ячейке с контентом, а не на фоне');
  const hardwareCell = page.locator('#paper .flex-hit-cell')
    .filter({ hasText: 'Спецификация на фурнитуру и покупные изделия' }).first();
  if (await hardwareCell.count()) {
    await hardwareCell.click();
    await page.waitForTimeout(250);
    ok(await page.locator('#layoutCellSettings [data-content-setting="spec.hardware"]').count() === 1,
      'у выбранной ячейки фурнитурной спецификации появляются её настройки');
    ok(await page.locator('#layoutCellSettings .row[data-path="layout.tables.spec.hardwareColumns"]').count() === 1,
      'в настройках фурнитуры есть выбор колонок');
    const delBox = await page.locator('#layoutCellSettings button[title="Удалить ячейку"]').boundingBox();
    ok(!!delBox && delBox.y >= 0 && delBox.y + delBox.height <= 1000,
      'у нижней ячейки меню параметров не уезжает за пределы окна');
  }
}

if (await gotoKind('assembly')) {
  await page.waitForTimeout(300);
  ok(await insideCell(page.locator('#paper svg text', { hasText: /^Поз$/ }).first(), 'assembly-positions'),
    'таблица позиций сборочного листа находится внутри своей flex-ячейки');
  const positionsCell = page.locator('#paper .flex-hit-cell[data-cell-id="assembly-positions"]');
  await positionsCell.click();
  const rowHeader = page.locator('#paper svg text', { hasText: /^Поз$/ }).first();
  const headerBeforeAlign = await rowHeader.boundingBox();
  await page.locator('#layoutCellSettings select[data-setting="alignX"]').selectOption('center');
  await page.waitForTimeout(300);
  const headerAfterAlign = await rowHeader.boundingBox();
  ok(!!headerBeforeAlign && !!headerAfterAlign && Math.abs(headerAfterAlign.x - headerBeforeAlign.x) > 2
    && await insideCell(rowHeader, 'assembly-positions'),
    'выравнивание X внутри ячейки реально смещает таблицу и не выводит её за границы');
  const viewCell = page.locator('#paper .flex-hit-cell[data-cell-id="assembly-view"]');
  await viewCell.click();
  await page.locator('#layoutCellSettings .flex-content-select').selectOption('positions');
  await page.waitForTimeout(300);
  ok(await insideCell(page.locator('#paper svg text', { hasText: /^Поз$/ }).first(), 'assembly-view'),
    'переназначение контента ячейки переносит в неё таблицу, а не оставляет прежнюю графику');
}

// 11. «заполнить ячейку» больше не растягивает контент
if (await gotoKind('spec')) {
  await page.waitForTimeout(300);
  const specCell = page.locator('#paper .flex-hit-cell[data-cell-id^="spec"]').first();
  await specCell.click();
  const fitOptions = await page.locator('#layoutCellSettings select[data-setting="fit"] option').allTextContents();
  ok(fitOptions.length === 2 && !fitOptions.some(text => /растянуть|заполнить/i.test(text)),
    'вариант «заполнить ячейку» убран из вписывания');
}

// 12. изменение выравнивания не прокручивает панель настроек наверх
{
  const aside = page.locator('main > aside');
  await page.evaluate(() => { document.querySelector('main > aside').scrollTop = 240; });
  const alignX = page.locator('#layoutCellSettings select[data-setting="alignX"]');
  await alignX.selectOption('end');
  await page.waitForTimeout(300);
  ok(await aside.evaluate(el => Math.abs(el.scrollTop - 240) < 6), 'меню параметров не перескакивает наверх при смене выравнивания');
}

// 13. вид детали: параметры перспективы не дублируются, выравнивание работает
if (await gotoKind('detail')) {
  await page.waitForTimeout(350);
  const viewCell = page.locator('#paper .flex-hit-cell[data-cell-id="detail-view"]');
  await viewCell.click();
  const settingsText = await page.locator('#layoutCellSettings').innerText();
  ok(!/Показывать перспективу|Проекция/.test(settingsText),
    'в параметрах вида детали нет дублей настроек перспективы');
  const contour = page.locator('#paper svg [data-tag="contour"]');
  const contourBox = () => page.evaluate(() => {
    const els = [...document.querySelectorAll('#paper svg [data-tag="contour"]')];
    if (!els.length) return null;
    const bs = els.map(el => el.getBBox());
    return {
      x0: Math.min(...bs.map(b => b.x)), x1: Math.max(...bs.map(b => b.x + b.width)),
      y0: Math.min(...bs.map(b => b.y)), y1: Math.max(...bs.map(b => b.y + b.height))
    };
  });
  const flexInput = page.locator('#layoutCellSettings input[data-setting="flex"]');
  await flexInput.fill('2');
  await flexInput.dispatchEvent('change');
  await page.waitForTimeout(250);
  await page.locator('#layoutCellSettings button', { hasText: 'По размеру контента' }).click();
  await page.waitForTimeout(300);
  const savedDetail = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2') || '{}').layout?.templates?.detail);
  const findNode = (node, id) => node?.id === id ? node : (node?.children || []).map(child => findNode(child, id)).find(Boolean);
  const viewNode = findNode(savedDetail, 'detail-view');
  ok(viewNode?.flex === 0 && (viewNode?.basis ?? 0) === 0,
    'кнопка «По размеру контента» снимает flex и оставляет ячейке натуральный размер');
  const before = await contourBox();
  const alignX = page.locator('#layoutCellSettings select[data-setting="alignX"]');
  const alignY = page.locator('#layoutCellSettings select[data-setting="alignY"]');
  await alignX.selectOption('end');
  await alignY.selectOption('end');
  await page.waitForTimeout(350);
  const after = await contourBox();
  ok(!!before && !!after && (after.x0 > before.x0 + 0.5 || after.y0 > before.y0 + 0.5),
    'выравнивание ячейки вида детали действительно смещает контур');
}

// 14. чекбоксы и списки параметров контента не сбрасывают прокрутку меню
if (await gotoKind('spec')) {
  await page.waitForTimeout(300);
  await page.locator('#paper .flex-hit-cell[data-cell-id^="spec"]').first().click();
  const inner = page.locator('#layoutCellSettings .flex-cell-settings');
  await inner.evaluate(el => { el.scrollTop = el.scrollHeight; });
  const top = await inner.evaluate(el => el.scrollTop);
  ok(top > 0, 'параметры контента прокручиваются внутри меню');
  const box = page.locator('#layoutCellSettings input[type=checkbox][data-content-setting]').first();
  const hasBox = await box.count() > 0;
  ok(hasBox, 'в параметрах контента есть переключатели');
  if (hasBox) {
    await box.uncheck();
    await page.waitForTimeout(350);
    const topAfter = await inner.evaluate(el => el.scrollTop);
    ok(Math.abs(topAfter - top) < 6, 'переключение чекбокса не сбрасывает прокрутку меню параметров');
    await box.check();
    await page.waitForTimeout(250);
  }
}

await page.screenshot({ path: join(OUT, 'editor.png'), fullPage: false });

// 17. свежие локальные параметры не затираются старым файлом при перезагрузке
if (layoutApiAvailable) {
  await page.evaluate(async () => {
    const local = JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2'));
    local.layout.lsk.arrow = 6;
    const seek = (node, id) => node?.id === id ? node : (node?.children || []).map(c => seek(c, id)).find(Boolean);
    const positions = seek(local.layout.templates.assembly, 'assembly-positions');
    positions.flex = 0;
    const stale = JSON.parse(JSON.stringify(local));
    stale.layout.lsk.arrow = 2;
    stale.layout.templates.assembly = JSON.parse(JSON.stringify(stale.layout.templates.assembly));
    seek(stale.layout.templates.assembly, 'assembly-positions').flex = 1;
    await fetch('/api/draw-layout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(stale)
    });
    const json = JSON.stringify(local);
    localStorage.setItem('bv.drawfmt.editor.workspace.v2', json);
    localStorage.setItem('bv.drawfmt.v1', json);
    localStorage.setItem('bv.drawfmt.editor.savedAt.v1', String(Date.now()));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(700);
  const persisted = await page.evaluate(async () => {
    const local = JSON.parse(localStorage.getItem('bv.drawfmt.editor.workspace.v2') || '{}');
    const server = await (await fetch('/api/draw-layout', { cache: 'no-store' })).json();
    const seek = (node, id) => node?.id === id ? node : (node?.children || []).map(c => seek(c, id)).find(Boolean);
    return {
      localArrow: local.layout?.lsk?.arrow,
      localFlex: seek(local.layout?.templates?.assembly, 'assembly-positions')?.flex,
      serverArrow: server.layout?.lsk?.arrow,
      serverFlex: seek(server.layout?.templates?.assembly, 'assembly-positions')?.flex
    };
  });
  ok(persisted.localArrow === 6 && persisted.localFlex === 0,
    'после перезагрузки сохранены и размер стрелок ЛСК, и flex ячейки позиций');
  ok(persisted.serverArrow === 6 && persisted.serverFlex === 0,
    'более свежий локальный формат дослан в файл, а не заменён старым');
} else ok(true, 'серверный файл формата недоступен — проверка приоритета пропущена');

// E2E редактирует шаблоны и серверный JSON, поэтому возвращаем сохранённую
// конфигурацию, с которой тест стартовал, вместо побочных настроек прогона.
if (baselineFormat) {
  await page.evaluate(async format => {
    await fetch('/api/draw-layout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(format) });
    const json = JSON.stringify(format);
    localStorage.setItem('bv.drawfmt.editor.workspace.v2', json);
    localStorage.setItem('bv.drawfmt.v1', json);
  }, baselineFormat);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(250);
}

console.log(errors.length ? '\nОшибки консоли:\n' + errors.slice(0, 10).join('\n') : '\nОшибок консоли нет.');
console.log(fails.length ? `\n✗ провалено: ${fails.length}` : '\n✓ все проверки пройдены');
await browser.close();
process.exit(fails.length ? 1 : 0);
