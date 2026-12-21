---
agent_id: "agent-mcp"
area: "мост MCP ↔ домен (src/mcp/**, src/mcpbridge.js), брифы для субагентов"
goal: "Новый харнесс поднимает агентов ростера по docs/agents/team.md и docs/agents/roster.json, получая самодостаточный бриф без контекста сессии."
barrier: "Бриф ≤ 700 слов с обязательными секциями (цель, порог, выборка, критерий, форма отчёта); субагент — только параллельное чтение/поиск."
sample: "Девять зон ростера (roster.json agents[]): format-keeper, script-keeper, ui2d, ui3d, draughts, agent-mcp, furniture-keeper, nesting-keeper, perf-keeper."
criterion: "node src/mcp/briefs/render-briefs.mjs валидирует все 9 брифов (≤700 слов, обязательные секции); npm run build и node --test 'tools/*.test.mjs' зелёные (2162/2160/0)."
task: "Шаблоны брифов: короткие, самодостаточные, с критерием готовности — чтобы новый харнесс поднимал агентов по docs/agents/team.md."
owns:
  - "src/mcp/**"
  - "src/mcpbridge.js"
docs:
  - "docs/VIEWER-MCP.md"
  - "docs/agents/team.md"
  - "docs/agents/roster.json"
---

# Бриф · {{agent_id}} — {{area}}

## Цель (ценность)
{{goal}}

## Порог / барьер
{{barrier}}

## Выборка
{{sample}}

## Критерий готовности
{{criterion}}

## Задание
{{task}}

## Правила работы
- Бриф ≤ 700 слов, 1–2 утверждения.
- Мост только маршрутизирует: логика инструментов — в src/mcp/tools.js, без DOM/three.js (§VIEWER-MCP.md).
- Работа идёт живым агентом; субагент — только параллельное чтение/поиск.
- Правки — только свои пути: {{owns}}. Коммит — только свои пути; чужие dirty-файлы не трогать.
- 429 — троттлинг: паузы 60 → 120 → 240 с, максимум 4 попытки; модель не менять.

## Контекст
- Репозиторий: {{repo}} (ветка {{branch}}).
- Корпус: {{corpus}}
- Доктрины зоны: {{docs}}.
- Базовая линия: тесты {{baseline_tests}}.

## Отчёт владельцу
8 строк по-русски: что измерено, числа с интервалом и n, решение, что дальше.
