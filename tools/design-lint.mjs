#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICON_DRAWINGS, PANEL_ICONS, icon } from '../src/ui/design/icons.js';
import { SKETCH_ICON_DRAWINGS } from '../src/ui/design/icons-sketch.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Проверяет соблюдение правил дизайн-системы (docs/agents/ui-design.md):
 * - чистота SVG-иконок в ICON_DRAWINGS и SKETCH_ICON_DRAWINGS;
 * - полнота PANEL_ICONS и иконок команд 2D-редактора;
 * - отсутствие голых цветовых литералов (вне var(--..., #fallback)) в app.css.
 */
export function runDesignLint() {
  const errors = [];
  const warnings = [];

  // 1. Иконки
  const allKeys = Object.keys(ICON_DRAWINGS);
  if (allKeys.length === 0) errors.push('ICON_DRAWINGS is empty');

  for (const key of allKeys) {
    const body = ICON_DRAWINGS[key];
    if (typeof body !== 'string' || !body.trim()) {
      errors.push(`ICON_DRAWINGS['${key}'] has empty body`);
      continue;
    }
    const svg = icon(key);
    if (!svg.includes('viewBox="0 0 24 24"')) {
      errors.push(`icon('${key}') missing viewBox="0 0 24 24"`);
    }
    if (/stroke-width\s*=/i.test(body)) {
      errors.push(`ICON_DRAWINGS['${key}'] has hardcoded stroke-width (must use --bv-icon-stroke)`);
    }
    if (/fill\s*=\s*["']#[0-9a-fA-F]+/i.test(body)) {
      errors.push(`ICON_DRAWINGS['${key}'] has hardcoded fill color (use data-fill or data-role="solid")`);
    }
    if (/style\s*=\s*["'][^"']*#[0-9a-fA-F]+/i.test(body)) {
      errors.push(`ICON_DRAWINGS['${key}'] has inline hex color in style`);
    }
  }

  // 2. Панели → иконки
  for (const [panelId, iconKey] of Object.entries(PANEL_ICONS || {})) {
    if (!ICON_DRAWINGS[iconKey]) {
      errors.push(`PANEL_ICONS['${panelId}'] references missing icon '${iconKey}'`);
    }
  }

  // 3. Команды 2D-редактора → иконки
  const commandsPath = path.join(ROOT, 'src/sketch/commands.js');
  if (fs.existsSync(commandsPath)) {
    const cmdSrc = fs.readFileSync(commandsPath, 'utf8');
    const iconMatches = cmdSrc.matchAll(/\bicon\s*:\s*['"]([a-zA-Z0-9_-]+)['"]/g);
    for (const m of iconMatches) {
      const k = m[1];
      if (!ICON_DRAWINGS[k]) {
        errors.push(`src/sketch/commands.js references missing icon '${k}'`);
      }
    }
  }

  // 4. app.css: отсутствие голых цветовых литералов вне var(..., fallback)
  const appCssPath = path.join(ROOT, 'src/ui/design/app.css');
  if (fs.existsSync(appCssPath)) {
    const raw = stripComments(fs.readFileSync(appCssPath, 'utf8'));
    const lines = raw.split(/\r?\n/);
    lines.forEach((line, idx) => {
      // Убираем var(--bv-..., fallback) перед проверкой литералов
      const withoutVarFallback = line.replace(/var\(\s*--[a-zA-Z0-9_-]+\s*,\s*[^)]+\)/g, 'var(--ok)');
      if (/#[0-9a-fA-F]{3,8}\b/.test(withoutVarFallback)) {
        errors.push(`src/ui/design/app.css:${idx + 1}: raw hex color literal outside var() fallback`);
      }
      if (/\brgba?\s*\(/i.test(withoutVarFallback)) {
        warnings.push(`src/ui/design/app.css:${idx + 1}: raw rgb/rgba() literal`);
      }
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      totalIcons: allKeys.length,
      sketchIcons: Object.keys(SKETCH_ICON_DRAWINGS).length,
      panelIcons: Object.keys(PANEL_ICONS || {}).length,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runDesignLint();
  console.log(`Design lint: ${res.stats.totalIcons} icons (${res.stats.sketchIcons} sketch, ${res.stats.panelIcons} panels)`);
  if (res.warnings.length) {
    console.warn(`Warnings (${res.warnings.length}):\n  ${res.warnings.join('\n  ')}`);
  }
  if (!res.ok) {
    console.error(`Errors (${res.errors.length}):\n  ${res.errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log('Design lint passed.');
}
