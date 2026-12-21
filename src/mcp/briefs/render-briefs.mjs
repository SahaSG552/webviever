// render-briefs.mjs — оркестраторский рендерер брифов: docs/agents/roster.json +
// src/mcp/briefs/zones/<id>.md → готовый самодостаточный бриф (team.md §2).
//
// Использование:
//   node src/mcp/briefs/render-briefs.mjs                     # превью всех зон + валидация
//   node src/mcp/briefs/render-briefs.mjs --agent ui2d        # одна зона
//   node src/mcp/briefs/render-briefs.mjs --out /tmp/briefs   # записать брифы в каталог
//   node src/mcp/briefs/render-briefs.mjs --task "своя задача" # переопределить {{task}}
//   node src/mcp/briefs/render-briefs.mjs --set goal="..."    # любой плейсхолдер (повторяемо)
//   node src/mcp/briefs/render-briefs.mjs --format json       # JSON по brief.schema.json
//
// Код выхода ≠ 0, если бриф нарушает правила: слов > 700 или нет обязательной секции.

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');

const REQUIRED_SECTIONS = ['## Цель', '## Порог', '## Выборка', '## Критерий готовности', '## Отчёт'];
const MAX_WORDS = 700;

function parseArgs(argv) {
  const args = { agent: null, out: null, task: null, format: 'md', sets: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--agent') args.agent = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--task') args.task = argv[++i];
    else if (a === '--format') args.format = argv[++i];
    else if (a === '--set') {
      const pair = argv[++i];
      const eq = pair.indexOf('=');
      if (eq < 0) {
        console.error(`[render] --set ожидает key=value, получено: ${pair}`);
        process.exit(2);
      }
      args.sets[pair.slice(0, eq)] = pair.slice(eq + 1);
    } else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

// Минимальный YAML-subset frontmatter: `key: значение` и списки `key:` + `  - item`.
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  let lastListKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    const listItem = /^\s+-\s+(.*)$/.exec(line);
    if (listItem && lastListKey) {
      (data[lastListKey] = data[lastListKey] || []).push(listItem[1].trim().replace(/^"(.*)"$/, '$1'));
      continue;
    }
    const kv = /^([A-Za-z_][\w]*):\s*(.*)$/.exec(line);
    if (kv) {
      const [, key, raw] = kv;
      const value = raw.trim();
      data[key] = value === '' ? [] : value.replace(/^"(.*)"$/, '$1');
      lastListKey = value === '' ? key : null;
    }
  }
  return { data, body: text.slice(m[0].length) };
}

function loadRoster() {
  return JSON.parse(readFileSync(join(repoRoot, 'docs/agents/roster.json'), 'utf8'));
}

function contextFromRoster(roster, agent) {
  const b = roster.baseline || {};
  return {
    repo: roster.project.repo,
    branch: roster.project.branch,
    corpus: `${roster.project.corpus} — ${roster.project.corpus_note.replace(/\.+$/, '')}.`,
    agent_id: agent.id,
    model: agent.model,
    area: agent.area,
    task: agent.first_task,
    owns: agent.owns || [],
    baseline_tests: b.tests || '',
    baseline_corpus: b.corpus_panels ? `панели ${b.corpus_panels}` : (b.corpus_tree || ''),
    baseline_battle: b.battle || '',
    baseline_open: b.open || '',
  };
}

function substitute(text, ctx) {
  return text.replace(/\{\{(\w+)\}\}/g, (all, key) => {
    const v = ctx[key];
    if (v == null) return all;
    return Array.isArray(v) ? v.join(', ') : String(v);
  });
}

function countWords(text) {
  return text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
}

function toJsonBrief(md, ctx) {
  const lines = md.split(/\r?\n/);
  const section = (title) => {
    const start = lines.findIndex(l => l.startsWith('## ' + title));
    if (start < 0) return '';
    const out = [];
    for (let i = start + 1; i < lines.length; i++) {
      if (lines[i].startsWith('## ')) break;
      out.push(lines[i]);
    }
    return out.join('\n').trim();
  };
  return {
    agent_id: ctx.agent_id,
    model: ctx.model,
    area: ctx.area,
    goal: section('Цель'),
    barrier: section('Порог'),
    sample: section('Выборка'),
    criterion: section('Критерий готовности'),
    task: ctx.task,
    owns: ctx.owns,
    docs: ctx.docs || [],
    rules: {
      max_words: MAX_WORDS,
      assertions: 2,
      live_agents: true,
      own_paths_only: true,
      rate_limit_429: { waits_s: [60, 120, 240], max_attempts: 4, never: 'не переключать модель' },
    },
    context: {
      repo: ctx.repo,
      branch: ctx.branch,
      corpus: ctx.corpus,
      baseline_tests: ctx.baseline_tests,
    },
    report: '8 строк по-русски: что измерено, числа с интервалом и n, решение, что дальше.',
  };
}

function validateBrief(id, md) {
  const problems = [];
  const words = countWords(md);
  if (words > MAX_WORDS) problems.push(`слов ${words} > ${MAX_WORDS}`);
  for (const s of REQUIRED_SECTIONS) {
    if (!md.includes(s)) problems.push(`нет секции «${s}»`);
  }
  const leftover = /\{\{\w+\}\}/.exec(md);
  if (leftover) problems.push(`не подставлен плейсхолдер ${leftover[0]}`);
  return { words, problems };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(readFileSync(join(here, 'README.md'), 'utf8'));
    return 0;
  }
  const roster = loadRoster();
  const zonesDir = join(here, 'zones');
  const ids = args.agent
    ? [args.agent]
    : readdirSync(zonesDir).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, '')).sort();

  const known = new Set(roster.agents.map(a => a.id));
  let failed = 0;
  const rendered = [];

  for (const id of ids) {
    const agent = roster.agents.find(a => a.id === id);
    if (!agent) {
      console.error(`[render] агент «${id}» нет в roster.json (известные: ${[...known].join(', ')})`);
      failed = 1;
      continue;
    }
    const raw = readFileSync(join(zonesDir, `${id}.md`), 'utf8');
    const { data, body } = parseFrontmatter(raw);
    const ctx = { ...contextFromRoster(roster, agent), ...data, ...args.sets };
    if (args.task) ctx.task = args.task;
    const md = substitute(body, ctx).trim() + '\n';
    const { words, problems } = validateBrief(id, md);
    const status = problems.length ? `FAIL (${problems.join('; ')})` : `ok, ${words} слов`;
    console.error(`[render] ${id}: ${status}`);
    if (problems.length) failed = 1;
    rendered.push({ id, md, json: toJsonBrief(md, ctx) });
  }

  if (args.out) {
    mkdirSync(args.out, { recursive: true });
    for (const { id, md, json } of rendered) {
      const ext = args.format === 'json' ? 'json' : 'md';
      const content = args.format === 'json' ? JSON.stringify(json, null, 2) + '\n' : md;
      writeFileSync(join(args.out, `${id}.${ext}`), content);
    }
    console.error(`[render] записано в ${args.out}`);
  } else if (args.format === 'json') {
    console.log(JSON.stringify(rendered.map(r => r.json), null, 2));
  } else {
    for (const { id, md } of rendered) {
      console.log(`\n===== ${id} =====\n`);
      console.log(md);
    }
  }
  return failed;
}

process.exit(main());
