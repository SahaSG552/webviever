// src/solidcraft/commands.js — ПОРТ CommandSpec из solidcraft.
//
// Оригинал: crates/engine/src/cmd/mod.rs:129 (struct CommandSpec) и реестр
// команд crates/engine/src/cmd (макросы, реестр, разбор команды по имени).
//
// Зачем: в solidcraft каждая команда — это СПЕЦИФИКАЦИЯ (id, название, вкладка
// и группа панели, иконка, горячая клавиша, документация параметров, условие
// доступности, обработчик). Реестр спецификаций — единая точка, из которой
// строятся: палитра команд, панели инструментов, подсказки клавиш и разбор
// команды по имени.
//
// В вьюере тот же приём применён к двум реестрам:
//   • src/commands.js — команды 3D-режима (скрыть, вид, экспорт, …);
//   • src/sketch/commands.js — команды 2D-редактора (не трогаем: файл правит
//     пользователь; формат совместим).

/**
 * Нормализовать спецификацию команды.
 * @param {object} s спецификация
 * @returns {object} заполненная спецификация
 */
export function commandSpec(s) {
  const sp = s || {};
  return {
    id: String(sp.id || ''),
    label: String(sp.label || sp.title || sp.id || ''),
    tab: sp.tab ? String(sp.tab) : '',
    panel: sp.panel ? String(sp.panel) : '',
    icon: sp.icon ? String(sp.icon) : '',
    shortcut: sp.shortcut ? String(sp.shortcut) : '',
    params: sp.params ? String(sp.params) : '',
    aliases: Array.isArray(sp.aliases) ? sp.aliases.map((a) => String(a)) : [],
    names: Array.isArray(sp.names) ? sp.names.map((a) => String(a)) : [],
    enabled: typeof sp.enabled === 'function' ? sp.enabled : () => true,
    run: typeof sp.run === 'function' ? sp.run : () => {},
    undoable: sp.undoable !== false,
    live: typeof sp.live === 'function' ? sp.live : null,
  };
}

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

/**
 * Реестр команд.
 * @param {Array<object>} specs спецификации
 * @returns {object} реестр
 */
export function createCommandRegistry(specs) {
  const list = (specs || []).map(commandSpec).filter((s) => s.id);
  const byId = new Map(list.map((s) => [s.id, s]));

  /** Все имена команды: id, название, алиасы, «имена» (русские синонимы). */
  const namesOf = (s) => [s.id, s.label, ...s.aliases, ...s.names].filter(Boolean);

  /** Найти команду по имени/сокращению (в т.ч. по алиасу). */
  function find(text) {
    const q = norm(text);
    if (!q) return null;
    for (const s of list) {
      for (const n of namesOf(s)) if (norm(n) === q) return s;
    }
    // префиксное совпадение — как в solidcraft (команда набирается по началу)
    for (const s of list) {
      for (const n of namesOf(s)) {
        const nn = norm(n);
        if (nn.startsWith(q) || nn.includes(q)) return s;
      }
    }
    return null;
  }

  /** Фильтр для палитры: по названию, группе, документации параметров. */
  function match(query) {
    const q = norm(query);
    if (!q) return list.slice();
    const out = [];
    for (const s of list) {
      const hay = [s.label, s.tab, s.panel, s.params, s.id, ...s.aliases, ...s.names]
        .filter(Boolean).map(norm).join(' ');
      if (hay.includes(q)) out.push(s);
    }
    return out;
  }

  /** Группировка по вкладке панели инструментов. */
  function byTab() {
    const out = new Map();
    for (const s of list) {
      if (!s.tab) continue;
      if (!out.has(s.tab)) out.set(s.tab, []);
      out.get(s.tab).push(s);
    }
    return out;
  }

  /** Группировка по группе (панели) внутри вкладки. */
  function byPanel() {
    const out = new Map();
    for (const s of list) {
      if (!s.panel) continue;
      const key = s.tab ? s.tab + ' / ' + s.panel : s.panel;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(s);
    }
    return out;
  }

  /** Карта горячих клавиш: 'Ctrl+S' → спецификация. */
  function shortcuts() {
    const out = new Map();
    for (const s of list) if (s.shortcut) out.set(s.shortcut.toLowerCase(), s);
    return out;
  }

  /** Выполнить команду по id (или спецификации). */
  function run(id, ctx, params) {
    const s = typeof id === 'string' ? byId.get(id) : id;
    if (!s) return null;
    if (!s.enabled(ctx)) return null;
    return s.run(ctx, params || {});
  }

  return { list, byId, find, match, byTab, byPanel, shortcuts, run, get size() { return list.length; } };
}
