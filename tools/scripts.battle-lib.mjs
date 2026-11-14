// tools/scripts.battle-lib.mjs — общая часть прогонов боевых скриптов.
//
// Разделено на модуль, чтобы один и тот же движок гонял и ОДИН скрипт
// (tools/scripts.run-battle.mjs), и ВСЕ скрипты папки разом
// (tools/scripts.battle-all.mjs).

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';
import { decodeScriptBytes } from '../src/scripts/encoding.js';

/** Модель .b3d → дерево вьювера. */
export async function loadModel(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const tree = parseRecords(payload);
  return toViewerModel(tree.roots).root;
}

/**
 * Файлы папки скрипта — в виртуальную ФС, чтобы `system.include` находил
 * соседние файлы (как вьювер, когда пользователь подключает папку).
 * @returns {Array<{path: string, bytes: Buffer}>}
 */
function folderFiles(dir, maxDepth = 3, maxFiles = 400) {
  const out = [];
  const walk = (d, depth) => {
    if (depth > maxDepth || out.length >= maxFiles) return;
    let items;
    try { items = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const it of items) {
      if (out.length >= maxFiles) return;
      if (it.name === 'node_modules' || it.name.startsWith('.')) continue;
      const p = path.join(d, it.name);
      if (it.isDirectory()) { walk(p, depth + 1); continue; }
      try { out.push({ path: p, bytes: fs.readFileSync(p) }); } catch (e) { /* нечитаемый — пропускаем */ }
    }
  };
  walk(dir, 0);
  return out;
}

/**
 * Путь к недостающему API из текста ошибки.
 * «X is not defined»            → глобал `X`
 * «interaction.UnSelectAll is not a function» → член namespace'а
 * @returns {string|null}
 */
function missingPathOf(message) {
  const m = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*) is not (?:a function|defined)/.exec(String(message || ''));
  return m ? m[1] : null;
}

/**
 * Заглушка недостающего API по пути: `a.b.c` — создаём/дополняем объекты
 * `a` → `b` и вешаем на последний пустую функцию.
 */
function stubPath(ctx, dotted) {
  const parts = dotted.split('.');
  let obj = ctx;
  for (let i = 0; i < parts.length - 1; i++) {
    let next;
    try { next = obj[parts[i]]; } catch (e) { next = undefined; }
    if (next === undefined || next === null) {
      next = {};
      try { obj[parts[i]] = next; } catch (e) { return false; }
    }
    obj = next;
  }
  try {
    obj[parts[parts.length - 1]] = function missingApiStub() { return undefined; };
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Прогнать скрипт в движке.
 *
 * @param {object} o
 * @param {string} o.script      путь к .js
 * @param {object} o.root        дерево модели (уже загружено)
 * @param {string} [o.modelFile] путь модели (в `Action.ModelFilename`)
 * @param {string} [o.article]   наименование изделия
 * @param {boolean} [o.probe]    разведка: нехватка глобалов ищется по ошибке,
 *                               глобал подменяется пустышкой, прогон повторяется
 * @returns {Promise<object>} {ok, error, stubbed, phaseGaps, lines, buttons, outputs}
 */
export async function runBattle(o) {
  const SCRIPT = o.script;
  // Боевые скрипты записаны в ANSI (cp1251) — читаем с определением кодировки.
  const SCRIPT_TEXT = decodeScriptBytes(fs.readFileSync(SCRIPT));
  const SCRIPT_DIR = o.dir || path.dirname(SCRIPT);
  const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');

  /** Глобалы, которых нет в движке: имя → где споткнулся скрипт. */
  const stubbed = new Map();

  function makeRuntime() {
    const ctx = vm.createContext({});
    const realm = {
      kind: 'vm',
      eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
      get: (name) => ctx[name],
      set: (name, value) => { ctx[name] = value; },
      has: (name) => name in ctx,
      delete: (name) => { delete ctx[name]; },
      global: () => ctx,
      dispose() { /* контекст живёт до конца прогона */ },
    };
    const rt = createScriptRuntime({ realm, document, scriptDir: SCRIPT_DIR });
    // Файлы папки скрипта — в ФС (как подключённая папка), иначе `system.include`
    // соседних файлов не находит, и скрипт падает на отсутствующих глобалах.
    if (o.withFolder !== false) {
      for (const f of folderFiles(SCRIPT_DIR)) {
        try { rt.addFile(f.path, f.bytes); } catch (e) { /* файл не кладём — не критично */ }
      }
    }
    rt.addScriptFile(path.basename(SCRIPT), SCRIPT_TEXT, SCRIPT_DIR);
    rt.setModel({
      // Свой экземпляр модели на скрипт: иначе скрипт, создавший панели,
      // оставил бы их в общем дереве и следующий скрипт увидел бы чужое.
      root: structuredClone(o.root),
      file: o.modelFile || '',
      article: o.article ? { name: o.article } : null,
      selected: [],
    });
    // Заглушки разведки: недостающий API есть, но ничего не делает.
    for (const dotted of stubbed.keys()) {
      if (dotted.includes('.')) stubPath(ctx, dotted);
      else ctx[dotted] = function missingApiStub() { return undefined; };
    }
    return rt;
  }

  let rt = makeRuntime();
  let res = rt.run(path.basename(SCRIPT));

  // Разведка: пока скрипт падает на «неизвестном API», подменяем его пустышкой
  // и повторяем прогон — так вскрывается вся нехватка, а не только первая.
  if (o.probe) {
    for (let i = 0; i < 40; i++) {
      if (res.ok) break;
      const name = missingPathOf(res.error && res.error.message);
      if (!name || stubbed.has(name)) break;
      stubbed.set(name, res.error.at || (res.error.message || ''));
      rt = makeRuntime();
      res = rt.run(path.basename(SCRIPT));
    }
  }
  rt.ui.syncNow();

  const lines = rt.lines();
  // Нехватка API: члены namespace'ов, которые заглушка отдаёт с номером фазы.
  const phaseGaps = new Set();
  for (const l of lines) {
    const m = /API «(.+?)» ещё не реализован \(фаза (.+?)\)/.exec(l.text);
    if (m) phaseGaps.add(`${m[1]} (фаза ${m[2]})`);
  }
  const buttons = Array.from(document.querySelectorAll('[data-bv-ui="button"]')).map((b) => b.textContent.trim());
  return {
    ok: res.ok,
    error: res.error || null,
    stubbed,
    phaseGaps,
    lines,
    buttons,
    outputs: rt.outputs(),
    rt,
    window,
    document,
  };
}
