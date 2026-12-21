---
agent_id: "furniture-keeper"
area: "каталоги фурнитуры и материалов (src/furn/**, src/catalog/**, public/db/**)"
goal: "Цвет и ширина материала из БД закрывают matTex/matWidth в выгрузке: расхождения 137+34 → 0."
barrier: "Не регрессировать каталоги: 57 групп / 500 позиций / 106 схем фурнитуры, 4 958 материалов; assignButtsTo не подменяет matArt именем (§AGENTS.md)."
sample: "public/db/materials.json (4 958) и public/furniture.json (57/500/106) — пересобранные базы; выгрузки эталонов корпуса."
criterion: "node tools/b3d-export-diff.mjs на эталонах — matTex/matWidth расхождений 0; node tools/furn-mesh-export.mjs --check зелёный; npm run build зелёный."
task: "Цвет и ширина материала из public/db ⇒ закрыть matTex/matWidth в выгрузке (137+34 расхождения)."
owns:
  - "src/furn/**"
  - "src/catalog/**"
  - "src/materials.js"
  - "public/db/**"
docs:
  - "docs/agents/catalog-plan.md"
  - "docs/agents/catalog-editors.md"
  - "docs/agents/materials.md"
  - "docs/agents/edges-plan.md"
  - "docs/agents/furniture-rules.md"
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
- Узел fastener — самостоятельная сущность; отверстия панелей — производные с fast = UID (§AGENTS.md).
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
