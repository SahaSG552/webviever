/**
 * Покрытие TOOL_INFO (src/sketch/tools.js) единым реестром команд
 * (src/sketch/commands.js). P0-2 (docs/agents/2d-tool-audit.md):
 * каждая команда реестра имеет описание шагов; описанные варианты
 * существуют в реестре (и наоборот — для команд, у которых варианты
 * описаны); у `dim` нет несуществующих шагов.
 *
 * Findings аудита (записи TOOL_INFO для них НЕ требуются — это не команды
 * реестра, набор команд не меняется):
 *  • `dims` — в реестре это ACTION «Размеры по БАЗИС» (панель авторазмеров),
 *    а не команда; справочная запись TOOL_INFO оставлена;
 *  • `convert` — был вне реестра (TOOL_TITLE_EXTRA в ui.js); P2-3: добавлен
 *    в COMMANDS (group 'edit', key null) с записью TOOL_INFO.convert;
 *  • `nodeEdit`, `grips` — состояния/возможности редактора, не команды.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from '../src/sketch/commands.js';
import { TOOL_INFO, toolName, toolStep, toolSteps, toolHelp } from '../src/sketch/tools.js';

test('TOOL_INFO покрывает каждую команду реестра (со непустыми шагами)', () => {
  const missing = [];
  for (const c of COMMANDS) {
    const info = TOOL_INFO[c.id];
    if (!info) { missing.push(c.id); continue; }
    assert.ok(Array.isArray(info.steps) && info.steps.length > 0, 'шаги у ' + c.id);
    for (const s of info.steps) assert.equal(typeof s, 'string', 'строка шага у ' + c.id);
    assert.ok(info.help, 'справка у ' + c.id);
  }
  assert.deepEqual(missing, [], 'команды без TOOL_INFO: ' + missing.join(', '));
});

test('описанные варианты TOOL_INFO совпадают с вариантами реестра', () => {
  for (const c of COMMANDS) {
    const info = TOOL_INFO[c.id];
    if (!info || !info.variants) continue;
    const regIds = (c.variants || []).map(v => v.id).sort();
    const infoIds = Object.keys(info.variants).sort();
    assert.deepEqual(infoIds, regIds, 'варианты ' + c.id + ': TOOL_INFO vs реестр');
    for (const vid of infoIds) {
      const v = info.variants[vid];
      assert.ok(Array.isArray(v.steps) && v.steps.length > 0, 'шаги варианта ' + c.id + '/' + vid);
    }
  }
});

test('сиротские записи TOOL_INFO — только известный finding аудита', () => {
  const cmdIds = new Set(COMMANDS.map(c => c.id));
  const orphans = Object.keys(TOOL_INFO).filter(id => !cmdIds.has(id)).sort();
  assert.deepEqual(orphans, ['dims'], 'dims — ACTION «Размеры по БАЗИС», не команда');
});

test('dim: нет несуществующего шага «Введите значение», промпты по типам размера', () => {
  const info = TOOL_INFO.dim;
  assert.ok(info, 'TOOL_INFO.dim есть');
  // сессионный контракт dim (P1-1/P1-2, ui/sessions.js): две точки → положение
  // размерной линии; 4-го шага «ввести значение» при построении нет — значение
  // правится после
  assert.equal(info.steps.length, 3, 'dim: 3 шага, несуществующего 4-го нет');
  for (const s of info.steps) assert.ok(!/Введите значение/.test(s), 'несуществующий шаг: ' + s);
  // стартовые промпты вариантов соответствуют типам размера (DIM_TYPES)
  const start = vid => info.variants[vid].steps[0];
  assert.match(start('dimlinear'), /точку/);
  assert.match(start('dimaligned'), /точку/);
  assert.match(start('dimradius'), /окружность или дугу/);
  assert.match(start('dimdiameter'), /окружность или дугу/);
  assert.match(start('dimangle'), /отрезок/);
});

test('toolStep/toolSteps/toolHelp читают добавленные записи', () => {
  for (const c of COMMANDS) {
    assert.equal(toolSteps(c.id), TOOL_INFO[c.id].steps.length, 'toolSteps ' + c.id);
    assert.equal(toolStep(c.id, 0), TOOL_INFO[c.id].steps[0], 'toolStep ' + c.id);
    assert.equal(toolHelp(c.id), TOOL_INFO[c.id].help, 'toolHelp ' + c.id);
    assert.ok(toolName(c.id).length > 0, 'toolName ' + c.id);
  }
});

test('toolStep/toolSteps с вариантом читают variant-specific шаги (P1-2: dim)', () => {
  // без варианта — общие шаги инструмента (поведение не меняется)
  assert.equal(toolStep('dim', 0), TOOL_INFO.dim.steps[0]);
  assert.equal(toolSteps('dim'), TOOL_INFO.dim.steps.length);
  // вариант dim: тип размера = вариант команды, свои шаги
  assert.equal(toolStep('dim', 0, 'dimradius'), 'Укажите окружность или дугу');
  assert.equal(toolStep('dim', 0, 'dimdiameter'), 'Укажите окружность или дугу');
  assert.equal(toolStep('dim', 0, 'dimangle'), 'Укажите первый отрезок');
  assert.equal(toolStep('dim', 1, 'dimangle'), 'Укажите второй отрезок');
  assert.equal(toolStep('dim', 1, 'dimradius'), 'Укажите положение размера (размерная линия)');
  assert.equal(toolSteps('dim', 'dimradius'), 2);
  assert.equal(toolSteps('dim', 'dimangle'), 3);
  assert.equal(toolSteps('dim', 'dimlinear'), 3);
  // неизвестный вариант — фолбэк на общие шаги
  assert.equal(toolStep('dim', 0, 'noSuchVariant'), TOOL_INFO.dim.steps[0]);
  assert.equal(toolSteps('dim', 'noSuchVariant'), TOOL_INFO.dim.steps.length);
  // вариант без своих шагов — фолбэк на общие
  assert.equal(toolStep('line', 0, 'noSuchVariant'), TOOL_INFO.line.steps[0]);
});
