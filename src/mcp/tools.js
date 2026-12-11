// src/mcp/tools.js — прикладные MCP-инструменты поверх домена и движка скриптов.
//
// Мост src/mcpbridge.js только маршрутизирует MCP-команды в эти функции.
// Здесь нет DOM/three.js: всё общение с вьювером идёт через явно переданные
// зависимости (runtime + пересборка сцены).

import {
  searchFasteners, fastenerTitle, fastenerArticle, groupNameOf,
  roleOf, roleTitle, schemePositions, schemeApplies, schemeQuantity, fastenerByKey,
} from '../furn/catalog.js';
import { validateInfo, freshInfo } from '../furn/info.js';
import { planScheme } from '../furn/plan.js';
import { findJoints } from '../furn/joints.js';

function limitOf(value, fallback = 50, max = 200) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.floor(n));
}

function schemeRows(cat) {
  const rows = [];
  for (const group of cat.groups || []) {
    for (const item of group.fasteners || []) {
      if (Number(item.class) !== 13) continue;
      rows.push({
        ...item,
        id: item.id,
        groupName: group.name,
        role: 'scheme',
        sourceFile: item.sourceFile || null,
      });
    }
  }
  for (const scheme of cat.schemes || []) rows.push(scheme);
  return rows;
}

function allFasteners(cat) {
  return (cat.groups || []).flatMap(g => (g.fasteners || []).map(f => ({ ...f, groupName: g.name })));
}

/**
 * Свежий паспорт позиции (buildInfo + ручные уточнения из `--info`).
 * Замороженный `f.info` из furniture.json устарел: у петли в нём нет чашки и
 * планки, формы сверления пустые.
 */
function infoOf(cat, f) {
  try {
    return freshInfo(f, { groupName: f.groupName || groupNameOf(cat, f.id) || '' });
  } catch {
    return f.info || null;
  }
}

function findFurniture(cat, args = {}) {
  const key = args.key != null ? String(args.key) : '';
  if (key) {
    const f = fastenerByKey(cat, key) || (cat.schemes || []).find(x => x.key === key);
    if (f) return f;
  }
  const id = args.id != null ? String(args.id) : '';
  if (id) {
    const f = allFasteners(cat).find(x => String(x.id) === id) || (cat.schemes || []).find(x => String(x.id) === id);
    if (f) return f;
  }
  const name = String(args.name || '').trim();
  if (name) {
    const f = allFasteners(cat).find(x => x.name === name) || (cat.schemes || []).find(x => x.name === name);
    if (f) return f;
  }
  return null;
}

function furnitureRow(cat, f) {
  const info = infoOf(cat, f);
  return {
    id: f.id,
    key: f.key || null,
    name: f.name,
    title: fastenerTitle(f),
    article: fastenerArticle(f),
    class: f.class,
    type: f.type,
    role: (info && info.role) || f.role || roleOf(f, f.groupName || groupNameOf(cat, f.id) || ''),
    group: f.groupName || groupNameOf(cat, f.id),
    aliases: f.aliases || [],
    source: f.source || null,
    info,
    infoErrors: validateInfo(info),
  };
}

export function createMcpTools(opts = {}) {
  const runtime = opts.runtime;
  const loadCatalog = opts.loadCatalog;
  const rebuildScene = typeof opts.rebuildScene === 'function' ? opts.rebuildScene : async () => {};
  const buildAllBrep = typeof opts.buildAllBrep === 'function' ? opts.buildAllBrep : async () => {};
  const getPanels = typeof opts.getPanels === 'function' ? opts.getPanels : () => [];

  async function catalog() {
    if (typeof loadCatalog !== 'function') throw new Error('Каталог фурнитуры недоступен');
    return loadCatalog();
  }

  return {
    async run_script(args = {}) {
      if (!runtime || typeof runtime.run !== 'function') throw new Error('Движок скриптов недоступен');
      const code = typeof args.code === 'string' ? args.code : '';
      if (!code.trim()) throw new Error('run_script: нужен непустой code');
      const rawName = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'mcp-agent.js';
      const name = rawName.replace(/[\\/]/g, '_');
      if (!/\.(?:js|mjs)$/i.test(name)) throw new Error('run_script: имя должно оканчиваться на .js или .mjs');
      runtime.addScriptFile(name, code);
      const result = runtime.run(name) || {};
      if (result.ok) {
        await rebuildScene();
        await buildAllBrep(true);
      }
      // Ответ уходит по JSON, а `result.value` — значение последнего выражения
      // скрипта: обёртка модели с геттерами и циклами, на которой `JSON.stringify`
      // падает, и агент не видит ни журнала, ни ошибки. Отдаём плоское и полезное.
      return {
        ok: !!result.ok,
        cancelled: !!result.cancelled,
        suspended: !!result.suspended,
        error: result.error || null,
        log: Array.isArray(result.logs) ? result.logs : [],
      };
    },

    async list_fasteners(args = {}) {
      const cat = await catalog();
      const query = typeof args.query === 'string' ? args.query : '';
      const role = typeof args.role === 'string' ? args.role : '';
      const limit = limitOf(args.limit);
      const rows = searchFasteners(cat, query)
        .map(f => ({
          id: f.id,
          name: f.name,
          title: fastenerTitle(f),
          article: fastenerArticle(f),
          class: f.class,
          type: f.type,
          role: f.role || roleOf(f, groupNameOf(cat, f.id) || ''),
          group: groupNameOf(cat, f.id),
        }))
        .filter(f => !role || f.role === role)
        .slice(0, limit);
      return { total: rows.length, limit, items: rows };
    },

    async list_schemes(args = {}) {
      const cat = await catalog();
      const query = String(args.query || '').trim().toLowerCase();
      const limit = limitOf(args.limit);
      const rows = schemeRows(cat)
        .filter(s => !query || String(s.name || '').toLowerCase().includes(query))
        .map(s => ({
          id: s.id,
          name: s.name,
          class: s.class,
          type: s.type,
          group: s.groupName || null,
          sourceFile: s.sourceFile || null,
          positions: schemePositions(s).map(p => ({
            name: p.name,
            position: p.position,
            class: p.class,
            type: p.type,
          })),
        }))
        .slice(0, limit);
      return { total: rows.length, limit, items: rows };
    },

    async validate_scheme(args = {}) {
      const cat = await catalog();
      const id = args.id != null ? String(args.id) : '';
      const name = String(args.name || '').trim();
      const rows = schemeRows(cat);
      const scheme = id
        ? rows.find(s => String(s.id) === id)
        : rows.find(s => String(s.name || '') === name);
      if (!scheme) throw new Error('Схема не найдена: ' + (id || name));
      const context = {
        length: Number(args.length),
        width: Number(args.width),
        thick1: Number(args.thick1),
        thick2: Number(args.thick2),
      };
      for (const key of Object.keys(context)) {
        if (!Number.isFinite(context[key])) delete context[key];
      }
      const applies = schemeApplies(scheme, context);
      return {
        id: scheme.id,
        name: scheme.name,
        role: 'scheme',
        roleTitle: roleTitle('scheme'),
        applies,
        quantity: applies.ok && context.length != null
          ? schemeQuantity(scheme, context.length, { saturate: args.saturate !== false })
          : null,
        positions: schemePositions(scheme),
      };
    },

    async plan_scheme(args = {}) {
      const cat = await catalog();
      const id = args.id != null ? String(args.id) : '';
      const name = String(args.name || '').trim();
      const rows = schemeRows(cat);
      const scheme = id
        ? rows.find(s => String(s.id) === id)
        : rows.find(s => String(s.name || '') === name);
      if (!scheme) throw new Error('Схема не найдена: ' + (id || name));
      const joint = {
        length: Number(args.length),
        width: Number(args.width),
        thick1: Number(args.thick1),
        thick2: Number(args.thick2),
      };
      for (const key of Object.keys(joint)) {
        if (!Number.isFinite(joint[key])) delete joint[key];
      }
      return planScheme(scheme, joint, { saturate: args.saturate !== false });
    },

    async describe_furniture(args = {}) {
      const cat = await catalog();
      const f = findFurniture(cat, args);
      if (!f) throw new Error('Фурнитура не найдена: ' + (args.key || args.id || args.name || ''));
      const row = furnitureRow(cat, f);
      return {
        ...row,
        params: f.params || {},
        table: f.table || [],
        positions: schemePositions(f),
        planes: f.planes || [],
        drilling: row.info ? row.info.drilling : null,
        install: row.info ? row.info.install : [],
        checks: row.info ? row.info.checks : [],
      };
    },

    async recommend_furniture(args = {}) {
      const cat = await catalog();
      const role = String(args.role || '').trim();
      const query = String(args.query || '').trim();
      const limit = limitOf(args.limit, 20, 50);
      const panels = Number(args.panels);
      const thick = Number(args.thick);
      let rows = query ? searchFasteners(cat, query) : allFasteners(cat);
      rows = rows.map(f => ({ f, info: infoOf(cat, f) }))
        .filter(({ f }) => !role || (f.info && f.info.role) === role || f.role === role)
        .filter(({ info }) => !Number.isFinite(panels) || !info || !info.mount || info.mount.panels === panels)
        .filter(({ info }) => !Number.isFinite(thick) || !info || !info.mount || !info.mount.params ||
          info.mount.params.Thick1 == null || Math.abs(Number(info.mount.params.Thick1) - thick) <= 0.6);
      const items = rows.slice(0, limit).map(({ f, info }) => ({
        ...furnitureRow(cat, f),
        why: [
          info && info.meaning && info.meaning.summary,
          info && info.mount && ('монтаж: ' + info.mount.fastType + ', панелей ' + info.mount.panels),
          info && info.confidence && ('достоверность: ' + info.confidence),
        ].filter(Boolean).join(' · '),
      }));
      return { total: rows.length, limit, items };
    },

    async check_furniture(args = {}) {
      const cat = await catalog();
      const f = findFurniture(cat, args);
      if (!f) throw new Error('Фурнитура не найдена: ' + (args.key || args.id || args.name || ''));
      const info = infoOf(cat, f);
      const issues = [];
      const warnings = [];
      if (!info) {
        warnings.push('у позиции нет паспорта info — проверка только по каталожным полям');
      } else {
        for (const e of validateInfo(info)) issues.push({ id: 'info', level: 'error', text: e });
        const p = (info.mount && info.mount.params) || {};
        const t1 = Number(args.thick1);
        const t2 = Number(args.thick2);
        if (Number.isFinite(t1) && p.Thick1 != null && Math.abs(Number(p.Thick1) - t1) > 0.6) {
          issues.push({ id: 'thickness1', level: 'error', text: `Thick1=${p.Thick1} мм, у детали ${t1} мм` });
        }
        if (Number.isFinite(t2) && p.Thick2 != null && Math.abs(Number(p.Thick2) - t2) > 0.6) {
          issues.push({ id: 'thickness2', level: 'error', text: `Thick2=${p.Thick2} мм, у детали ${t2} мм` });
        }
        const length = Number(args.length);
        if (Number.isFinite(length) && p.MinLength != null && length < Number(p.MinLength)) {
          issues.push({ id: 'minLength', level: 'error', text: `длина ${length} мм меньше MinLength=${p.MinLength} мм` });
        }
        const width = Number(args.width);
        if (Number.isFinite(width) && p.MinWidth != null && width < Number(p.MinWidth)) {
          issues.push({ id: 'minWidth', level: 'error', text: `ширина ${width} мм меньше MinWidth=${p.MinWidth} мм` });
        }
        if (info.checkIntersection || f.checkIntersection) {
          warnings.push('схема требует CheckIntersection: проверить пересечение с соседним крепежом');
        }
        const forms = (info.drilling && (info.drilling.panel1 || []).concat(info.drilling.panel2 || [])) || [];
        if (!forms.length) warnings.push('в info нет форм сверления — монтаж по умолчанию (без отверстий)');
      }
      return {
        ...furnitureRow(cat, f),
        ok: issues.length === 0,
        issues,
        warnings,
      };
    },

    async find_joints(args = {}) {
      const panels = getPanels();
      const joints = findJoints(panels, {
        minLength: Number(args.minLength) > 0 ? Number(args.minLength) : 1,
      });
      const uid = args.uid != null ? String(args.uid) : '';
      const rows = (uid ? joints.filter(j => j.panels.includes(uid)) : joints)
        .slice(0, limitOf(args.limit, 100, 500));
      return { total: rows.length, panels: panels.length, items: rows };
    },
  };
}
