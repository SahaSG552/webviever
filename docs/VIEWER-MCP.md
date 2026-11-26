# VIEWER-MCP — мост «агент ↔ вьювер» (спецификация)

Цель: агент (OpenCode + `smlibpy-mcp`) строит деталь **со структурой** и кладёт её
в сцену вьювера; вьювер отдаёт агенту контекст (дерево, выборку, снапшоты).

## Транспорт (следующий этап реализации)

Отдельный процесс `viewer-mcp` (Node, stdio): держит WebSocket к вьюверу
(вьювер открывает `?mcp=порт`), проксирует вызовы в `window.__viewer`/`__fileops`.

## Инструменты (все уже есть в коде — обернуть)

| MCP-tool | Источник во вьювере |
|----------|---------------------|
| `get_tree` | `model.root` → компакт JSON (uid/type/name/artPos/children, top-2 уровня + counts) |
| `get_stats` | `model.stats`, article |
| `select` | `selectByUids([...])` |
| `set_visibility` | `setVisOp` |
| `save_b3d` | `buildB3dSave` (тот же путь, что «Сохранить»): `bytes`/`b64`, round-trip; `path` — записать файл на диск хоста |
| `snapshot` | canvas screenshot (PNG) — глаза агента |
| `brep_build` | `buildPanelPart` + `panelDebug` (volume/valid) |
| `export_step/stl/glb` | `exportDoc` (правило: выделенное, иначе видимое) |
| `import_step` | **НОВОЕ**: STEP→узлы. `step_import` движка уже в воркере (`step_reader.d.ts`): распарсить тела → создать `panel`-узлы (контур = проекция? упрощённо body/importmesh + gsize) → вставить в дерево + история |
| `save_snapshot/load_snapshot` | `modeldb.js` (IndexedDB) |

## Безопасность моста (после аудита)

- WebSocket и HTTP слушают **только 127.0.0.1**; Origin-гейт и Host-гейт
  (DNS-rebinding → 403). CLI-агент (curl/скрипты) идёт без Origin — работает.
  Origin первой подключившейся вкладки прибивается к сессии (PIN): страницы
  соседних localhost-портов сессию не перехватывают; после ухода всех вкладок
  пин сбрасывается.
- `VIEWER_MCP_TOKEN=…` — вкладка передаёт токен из адреса
  (`http://localhost:5173/?mcp=8765&token=…`), HTTP-агент — заголовок
  `x-viewer-token`.
- `VIEWER_MCP_ROOTS='E:/Работа;C:/DXF'` (разделитель `;`) — allowlist корней для
  файловых инструментов моста (`run_script_path`, `preload_dir`,
  `mount_scripts_dir`, `save_b3d`). Симлинки внутри корней пропускаются при
  обходе.
- `VIEWER_MCP_WRITES=1` — разрешить `save_b3d` писать файл на диск (по
  умолчанию мост только возвращает b64 — файл пишет агент).
- `page_eval` (произвольный JS во вкладке) **выключен по умолчанию** — включается
  только `VIEWER_MCP_ALLOW_PAGE_EVAL=1` для процесса моста: это прямая эскалация
  к сохранённым во вкладке папкам ФС. Диагностику вести через узкие инструменты.
- POST /call — только `application/json`, тело ≤ 10 МБ.

## Формат ответа агента (деталь со структурой)

1. `*.py` — параметрический smlibpy-скрипт (исходник, версии).
2. `<node>…</node>` — фрагмент model.xml по `skills/smlib-modeling/SKILL.md`.
3. Проверки: объём по формуле ≈ `panelDebug().volume`, bbox tools, скриншот.

## Панель «Агент» во вьювере (этот ход)

Поле задачи → «Собрать промпт» (дерево-контекст + задача + формат ответа) → clipboard.
История задач (LS). Вставка результата — через Файл → Открыть.
