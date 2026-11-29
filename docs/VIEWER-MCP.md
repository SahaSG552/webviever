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
| `open_b3d` | Открыть `.b3d` в текущей вкладке (как «Открыть файл»): `b64` — содержимое, `name` — имя для заголовка |
| `get_diagnostics` | журнал диагностики документа (`src/diag.js`, панель «Диагностика»): `counts` — сводка по категориям `brep\|import\|save\|script\|other`, `entries` — строки; фильтры `cat`/`sev`/`limit`. Агент видит ошибки открытой модели сразу после загрузки, не дожидаясь консоли. Сюда же попадают гибель/перезапуск BREP-воркера (таймаут 120 с) и отказ прогрева движка |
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

## Панель «Агент» во вьювере (`src/agentpanel.js`)

Поле задачи + структурный бриф (build-spec, §build-spec в
`docs/agents/model-builder.md`) → кнопка «Отправить агенту» кладёт задание в
очередь моста; агент забирает, отвечает — панель опрашивает ответы каждые 3 с и
показывает статус `done`/`error`/`question` (вопросы — списком). Без моста —
fallback «Скопировать промпт» (clipboard, старое поведение). История задач —
localStorage (`bv.agenttasks`). HTTP-порт моста панель определяет пробой
(`mcp+1`, затем `mcp`) и кэширует: WS-порт из `?mcp=` ≠ HTTP-порту.

## Канал «панель Агент ⇄ внешний агент» (agent_task_* / agent_result_*)

Задания и результаты живут в памяти процесса моста (перезапуск моста очередь
теряет — панель может переотправить из истории). Панель кладёт задания через
HTTP; внешний агент работает теми же инструментами (stdio-клиент или
`POST http://127.0.0.1:8766/call {"name":...,"args":{...}}`).

| Инструмент | Семантика |
|------------|-----------|
| `agent_task_put` | Задание в очередь (FIFO, ≤ 50): `task` — текст брифа, `spec` — build-spec (объект), `images` — data-URL/b64 (≤ 8), `id` — свой id (иначе `T<n>`). → `{ok, id, pending}` |
| `agent_task_next` | Взять следующее задание (уходит в inflight, не теряется). `{task:null}` — очередь пуста |
| `agent_task_list` | `{pending:[{id,at,task}], inflight:[id], results:[{id,status,summary}]}` |
| `agent_result_post` | Ответ агента: `id`, `status` `done\|error\|question`, `summary`, `questions[]` (≤ 20). Повторный post по тому же id — обновление результата |
| `agent_result_get` | `{id}` → `{result}`; без id → `{results}` (последние 20, панель чистит после показа) |

Типовой цикл агента: `agent_task_next` → (уточнения? `agent_result_post
question`) → сборка по `docs/agents/model-builder.md` (SKILL + build-spec,
инструменты моста `run_script`/`import_model_xml`/`panel_debug`/`snapshot`/
`get_diagnostics`) → `agent_result_post done` → пользователь открывает модель.
Результаты держатся последними 20.

**Исполнитель очереди** — не часть моста: это внешний агент (сессия Vibe),
опрашивающий `agent_task_list` по расписанию. Пока никто не опрашивает,
задания просто лежат (панель показывает «в очереди»).

**Кодировка:** из Git Bash на Windows `curl -d '…кириллица…'` шлёт cp1251 —
мост принимает байты как есть, в панели будет mojibake. Русские тексты —
только через `node -e "fetch(...)"` (UTF-8) или из страницы.
