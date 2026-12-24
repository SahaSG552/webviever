---
agent_id: "ui2d"
area: "2D-редактор (src/sketch/**, src/draw/**)"
goal: "2D-редактор соответствует дизайн-системе: токены, иконки, a11y — без литералов цветов вне tokens.css."
barrier: "Не ломать работающий 2D: панели имеют независимые scope main/sketch через setPanelScope; новые панели 2D регистрируются с scope:'sketch' (§panels-layout)."
sample: "Аудит по docs/agents/ui-design.md на основных сценах 2D-редактора; скриншоты до/после правок."
criterion: "Правки только по токенам/иконкам из src/ui/design/; a11y-проверка (@ui-sdk/core); npm run build и node --test 'tools/*.test.mjs' зелёные (2162/2160/0)."
task: "Аудит 2D по docs/agents/ui-design.md (токены, иконки, a11y) с правками и скриншотами."
owns:
  - "src/sketch/**"
  - "src/draw/**"
docs:
  - "docs/agents/ui-design.md"
  - "docs/agents/2d-refactor-plan.md"
  - "docs/agents/panels-layout.md"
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
- Цвета/метрики — только из src/ui/design/tokens.css; иконки — из src/ui/design/icons.js; темы через data-theme, без prefers-color-scheme для хрома (§ui-design).
- Новая панель — только через mountPanels()/addPanel(); меню ПКМ — из panelMenuEntries() (§panels-layout).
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
