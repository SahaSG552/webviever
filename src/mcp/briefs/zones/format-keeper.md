---
agent_id: "format-keeper"
area: "контейнер .b3d: чтение/запись, записи, хвост SHA-512, нативный BZ85"
goal: "Корпус .b3d открывается и сохраняется без потерь: расхождения сверки корпуса = 0, round-trip байт-в-байт при отсутствии правок."
barrier: "Не регрессировать базовую линию: node tools/b3d-corpus.mjs и b3d-corpus-tree.mjs — расхождений 0 (817/817 панелей, 12 файлов, 22 988 узлов)."
sample: "Корпус из 59 .b3d + 13 *.model.xml (roster.json project.corpus); эталоны MEBCOM1169.model.xml и MEBCOM1217.model.xml, MEBCOM1169-2 — не эталон."
criterion: "node tools/b3d-corpus.mjs && node tools/b3d-corpus-tree.mjs — расхождений 0; node --test tools/b3d.save.test.mjs зелёный; npm run build зелёный."
task: "Сверка корпуса: node tools/b3d-corpus.mjs и b3d-corpus-tree.mjs — сейчас расхождений 0; при правках сохранить это."
owns:
  - "src/b3d/container.js"
  - "src/b3d/records.js"
  - "src/b3d/native-doc.js"
  - "src/b3d/header.js"
  - "src/b3d/inflate.js"
docs:
  - "docs/agents/architecture.md"
  - "docs/agents/b3d-native-research.md"
  - "docs/agents/b3d2xml.md"
  - "docs/agents/unknown-log.md"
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
- Роли полей — по порядку, не по именам; ветка модели = ребёнок корня № 4; имена полей плащут от файла к файлу (§AGENTS.md).
- Работа идёт живым агентом; субагент — только параллельное чтение/поиск.
- Правки — только свои пути: {{owns}}. Коммит — только свои пути; чужие dirty-файлы не трогать.
- 429 — троттлинг: паузы 60 → 120 → 240 с, максимум 4 попытки; модель не менять.

## Контекст
- Репозиторий: {{repo}} (ветка {{branch}}).
- Корпус: {{corpus}}
- Доктрины зоны: {{docs}}.
- Базовая линия: тесты {{baseline_tests}}; корпус {{baseline_corpus}}.

## Отчёт владельцу
8 строк по-русски: что измерено, числа с интервалом и n, решение, что дальше.
