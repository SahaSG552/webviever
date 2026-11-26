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

## CSP-сплит (после аудита)

- Главный документ (index.html) — строгая CSP: `script-src 'self'` **без
  `unsafe-eval`** (wasm-исключение — `'wasm-unsafe-eval'`), `connect-src` —
  self + loopback ws/http (мост, HMR), `object-src 'none'`. Инлайн-скрипты
  запрещены — theme-загрузка вынесена в `public/boot-theme.js`.
- `unsafe-eval` живёт ровно в одном месте — `public/realm.html`, документ-области
  скриптов (`src/scripts/realm.js` грузит его в скрытый iframe). Обойти главный
  CSP через about:blank/srcdoc/blob нельзя — локальные схемы наследуют CSP
  родителя, поэтому для realm нужен настоящий документ с этого же origin.
- Ограничение (честно): инъекция `<script>` в главный документ всё ещё может
  создать второй iframe realm.html и получить eval — CSP здесь глубинная защита
  от случайного/наивного исполнения, а не граница доверия. Граница — пункт
  ниже: подключение папки скриптов = доверие её коду как локальному.
- `page_eval` при CSP исполняет код в realm-документе; `window`/`document`
  родителя подставляются параметрами вызова. Важно: код без «window.»
  (переменная верхнего уровня) резолвится в глобальной области realm, а не
  вкладки.
- Регресс-тесты: `node --test tools/csp.test.mjs`.

## Формат ответа агента (деталь со структурой)

1. `*.py` — параметрический smlibpy-скрипт (исходник, версии).
2. `<node>…</node>` — фрагмент model.xml по `skills/smlib-modeling/SKILL.md`.
3. Проверки: объём по формуле ≈ `panelDebug().volume`, bbox tools, скриншот.

## Панель «Агент» во вьювере (этот ход)

Поле задачи → «Собрать промпт» (дерево-контекст + задача + формат ответа) → clipboard.
История задач (LS). Вставка результата — через Файл → Открыть.
