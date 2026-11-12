// src/mcp/tools.js — прикладные MCP-инструменты поверх домена и движка скриптов.
//
// Мост src/mcpbridge.js только маршрутизирует MCP-команды в эти функции.
// Здесь нет DOM/three.js: всё общение с вьювером идёт через явно переданные
// зависимости (runtime + пересборка сцены).

import {
  searchFasteners, fastenerTitle, fastenerArticle, groupNameOf,
  roleOf, roleTitle, schemePositions, schemeApplies, schemeQuantity,
} from '../furn/catalog.js';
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
      const result = runtime.run(name);
      if (result && result.ok) {
        await rebuildScene();
        await buildAllBrep(true);
      }
      return result;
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
