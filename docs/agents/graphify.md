# docs/agents/graphify.md — граф проекта: правило и инструкция агенту

> **Назначение файла.** Два требования одним документом:
> 1. **Правило:** в конце большой задачи — обновить граф проекта (`graphify update`).
> 2. **Инструкция агенту:** как пользоваться графом для изучения и навигации по проекту
>    вместо слепого чтения всех файлов.

Граф — это машинная карта кода: узлы (функции, классы, файлы) и рёбра (вызовы, импорты,
наследование, ссылки). Он даёт ответ на вопросы «кто вызывает X», «что сломается, если
изменить X», «как пройти от A до B» за секунды вместо часов чтения.

---

## 1. Состояние графа в этом репозитории

| что | значение |
|---|---|
| файл графа | `graphify-out/graph.json` (4.7 МБ) |
| узлов / рёбер | 6724 / 15809 |
| режим сборки | `code_only: true` (код + AST; без семантических LLM-рёбер) |
| корень | `graphify-out/.graphify_root` → корень проекта |
| манифест | `graphify-out/manifest.json` — какие файлы попали в граф |
| кэш AST | `graphify-out/cache/ast/` — переиспользуется при пересборке |
| визуализация | `graphify-out/graph.html` |
| игнорируется | `.graphifyignore`: `node_modules/`, `dist/`, `dev/`, `scratch/`, `tmp/`, `public/samples/`, `public/db/`, `public/fonts/` |

**CLI:** `graphify` в PATH (пакет 0.9.103). Каждый вызов печатает предупреждение
`skill at C:\Users\User\.copilot\skills\graphify is from graphify 0.8.35, package is 0.9.103`
— это устаревшая копия skill-файла для **Copilot CLI**, к нашему агенту отношения не имеет.
**Источник истины — этот документ и `graphify --help`, а не skill-файл в `~/.copilot`.**

---

## 2. ПРАВИЛО: «в конце большой задачи — сделать graphify»

### 2.1 Когда обновлять

**Обязательно — в финале любой задачи, которая меняла код**, то есть:

- добавлена/удалена/переименована функция, класс, файл;
- изменены экспорты модуля или связи между модулями;
- файл вынесен/разделён/объединён;
- после массового рефакторинга (удаление дубликатов, перенос кода в ядро).

**Не обязательно** — если задача была чисто читающей (исследование, аудит, разбор
формата), или менялись только данные/документация без правок `.js`/`.mjs`.

### 2.2 Команда

```powershell
# из корня проекта: переизвлечь код и обновить graph.json (без LLM — быстро)
graphify update .

# после рефакторинга, удалившего много кода: пересборка может дать меньше узлов,
# и update откажется перезаписывать — тогда нужен --force
graphify update . --force

# пересобрать кластеризацию и подписи сообществ (нужен LLM-бэкенд; опционально)
graphify cluster-only .
graphify label . --missing-only
```

`--force` также доступен как переменная окружения `GRAPHIFY_FORCE=1`.
Опция `--no-cluster` перезапишет граф «сырым» извлечением без кластеров — для
быстрой навигации по свежему коду это допустимо, но `graph.html` станет беднее.

### 2.3 Проверка результата

```powershell
# 1) граф помечен как устаревший?
graphify check-update .

# 2) сколько узлов и хабов стало
node -e "const g=JSON.parse(require('fs').readFileSync('graphify-out/graph.json','utf8'));console.log('nodes',g.nodes.length,'edges',g.edges.length)"
graphify god-nodes --graph graphify-out/graph.json --top 15

# 3) есть ли «схлопывание» рёбер с одинаковыми концами (потеря связей)
graphify diagnose multigraph --graph graphify-out/graph.json
```

`check-update` молчит — значит граф актуален. Если после `update` число узлов упало
неожиданно — скорее всего файлы переехали или были удалены; сверьте `manifest.json`.

### 2.4 Когда НЕ надо

- Не запускать `graphify extract` (полное семантическое извлечение с LLM) в обычном цикле:
  это долго и дорого. `update` достаточно.
- Не запускать `graphify update` на каждый чих: он инкрементален, но всё равно
  переписывает `graph.json`. Достаточно один раз в финале задачи.

---

## 3. Инструкция агенту: как пользоваться графом

### 3.1 Главный принцип

**Сначала граф — потом чтение файлов.** Граф отвечает на «где и как связано» за секунды.
Файл читают только когда граф уже показал, что смотреть.

Типовой цикл:

1. `graphify query "<вопрос своими словами>"` — найти релевантные узлы.
2. `graphify explain "<узел>" --all` — развернуть связи конкретного узла.
3. `graphify affected "<узел>"` — оценить blast radius перед правкой.
4. Прочитать **точечно** только нужные файлы (по `source_file` + `source_location` из графа).
5. В финале — `graphify update .` (§2).

### 3.2 Команды навигации

#### `query` — семантический BFS-поиск по графу

```powershell
graphify query "furniture hardware fastener catalog schemes" --graph graphify-out/graph.json --budget 1200
graphify query "как считается кромка на панели" --graph graphify-out/graph.json --depth 3
graphify query "откуда берётся сторона операции" --graph graphify-out/graph.json --seed "src/sketch/side.js"
```

- `--budget N` — ограничение вывода в токенах (по умолчанию 2000).
- `--depth N` — глубина обхода 1..6 (по умолчанию 2).
- `--seed X` — стартовая точка вместо keyword-match (id, label или путь файла; можно повторять).
- `--context R` — фильтр по типу ребра (повторяемый).
- `--dfs` — обход в глубину вместо ширины.

Код возврата: `0` — есть ответ, `3` — неоднозначное имя (в выводе кандидаты),
`4` — узел не найден.

#### `explain` — карта одного узла

```powershell
graphify explain "openSketchMode" --graph graphify-out/graph.json --all
```

Вывод: `Source` (файл + строка), `Degree` (число связей), затем все рёбра с указанием
направления и типа: `<-- imports`, `--> calls`, `contains`. Это главный инструмент
для быстрого понимания «что делает эта функция и кого трогает».

#### `affected` — обратный обход: что сломается

```powershell
graphify affected "fastenerCatalog" --graph graphify-out/graph.json --depth 1
graphify affected "sideState" --graph graphify-out/graph.json --depth 2 --relation calls
```

Перед изменением функции — обязательный прогон: показывает всех вызывающих и импортирующих.

#### `path` — маршрут между двумя узлами

```powershell
graphify path "fastenerCatalog" "openSketchMode" --graph graphify-out/graph.json
graphify path "fastenerCatalog" "openSketchMode" --graph graphify-out/graph.json --undirected
```

По умолчанию поиск направленный (`--directed`). Если путь не найден — повторить
с `--undirected`: связи «содержит»/`imports` часто идут в сторону, обратную ожидаемой.

#### `god-nodes` — архитектурные хабы

```powershell
graphify god-nodes --graph graphify-out/graph.json --top 15
graphify god-nodes --graph graphify-out/graph.json --top 30 --json
```

Показывает самые связанные узлы — точки с максимальным риском и максимальной ценностью
рефакторинга. **Это главный вход для работы «унификация и декомпозиция».**

#### `diagnose multigraph` — качество графа

```powershell
graphify diagnose multigraph --graph graphify-out/graph.json --json --max-examples 10
```

Показывает рёбра с одинаковыми концами, которые могли схлопнуться (потеря связей).
Если важен полный обзор — запускать с `--extract-path <путь к извлекателю>`.

#### Обратная связь (память графа)

```powershell
graphify save-result --question "..." --answer "..." --type query --nodes "src_b3d_roles_fastenercatalog" --outcome useful
graphify reflect --out graphify-out/reflections/LESSONS.md
```

`--outcome` ∈ `useful | dead_end | corrected`; при `corrected` добавляется
`--correction "что было правильным ответом"`. `reflect` собирает накопленные ответы
в детерминированный документ уроков.

#### Экспорт и визуализация

```powershell
graphify export html --graph graphify-out/graph.json        # интерактивный граф
graphify tree --graph graphify-out/graph.json                # D3-дерево
graphify export wiki --graph graphify-out/graph.json         # статьи-wiki
graphify export callflow-html --graph graphify-out/graph.json
```

---

## 4. Карта хабов текущего проекта

Результат `graphify god-nodes --top 15` на текущем графе — опорные точки для
рефакторинга и для понимания, куда «смотрит» система:

| узел | связей | что это |
|---|---|---|
| `openSketchMode()` | 513 | точка входа в 2D-редактор (`src/sketch/ui.js:160`) — главный хаб |
| `draw()` | 115 | отрисовка сцены |
| `sk()` | 105 | выбор скетча |
| `createTool()` | 99 | фабрика инструментов |
| `downInner()` | 98 | обработка клика |
| `createModelApi()` | 77 | API модели для скриптов (`src/scripts/api/model.js`) |
| `panelCtx()` | 69 | контекст панели в редакторе |
| `createScriptRuntime()` | 68 | движок скриптов (`src/scripts/runtime.js`) |
| `quatRot()` | 55 | кватернионные повороты (`src/b3d/xform.js:16`) |
| `solveNow()` | 54 | пересчёт ограничений (`src/sketch/solver.js`) |
| `createSectionEditor()` | 50 | редактор сечения паза |
| `showInfo()` | 49 | инфо-панель |
| `pointOf()` | 49 | доступ к точке скетча (`src/sketch/model.js`) |
| `refreshPanel()` | 42 | обновление панели свойств |
| `fastenerCatalog()` | 8 | каталог крепежа (`src/b3d/roles.js:302`) |

**Ключевые хабы фурнитуры** (`graphify query "furniture hardware fastener catalog schemes"`):
`fastenerCatalog()` → `catalogParts()` / `drillBranch()` / `refFieldStats()` / `formNameOf()`;
`src/furn/catalog.js`; `tools/furn-schemes.mjs`; `tools/fasteners-config.mjs`;
`fastenerFast()` (`src/b3d/adapter.js:1157`); `furnitureHtml()` / `furnitureOf()` /
`replaceFurniture()` (`src/main.js`).

**Практический вывод:** `src/sketch/ui.js` (397 КБ) — это одновременно и хаб, и место
наибольшей дупликации. Любая работа по унификации должна начинаться с его карты
связей, а не с чтения целиком.

---

## 5. Ограничения и подводные камни

1. **Граф стареет.** После правок кода он неполон, пока не выполнен `graphify update .`.
   Проверка: `graphify check-update .`
2. **Имена неоднозначны.** `explain`/`query` по общему имени (`draw`, `panelCtx`)
   могут попасть не туда. При коде возврата 3 — выбирать из списка кандидатов.
   Надёжнее — `id` вида `src_b3d_roles_fastenercatalog` или путь файла в `--seed`.
3. **`--undirected` для `path`.** Направленный поиск между слоями импорта часто
   не находит путь; `--undirected` возвращает его.
4. **Широкий `grep`/`rg` по вложенным каталогам в этом репозитории периодически
   падает с `ripgrep exited with code 2`.** Для широких поисков использовать
   `Select-String` через PowerShell или точечный `path` в `grep`-инструменте.
5. **Граф не знает бизнес-правил.** Он отвечает «как связано», но не «по правилам
   Базиса»: роли полей, сторона сущности, приоритет толщины — это `docs/agents/*.md`.
   Граф и документация работают в паре.
6. **Граф построен в `code_only` режиме** — семантических (LLM-выведенных) рёбер нет,
   только AST: вызовы, импорты, наследование. Для навигации по связям этого достаточно;
   для понимания «почему» нужен код.

---

## 6. Быстрый чек-лист для агента

- [ ] Перед исследованием большой подсистемы — `graphify query`/`explain` вместо чтения всех файлов.
- [ ] Перед правкой функции — `graphify affected "<узел>"`, чтобы знать blast radius.
- [ ] При поиске дублирования — `graphify god-nodes --top 30`.
- [ ] Для маршрута между слоями — `graphify path ... --undirected`.
- [ ] В финале задачи, менявшей код — `graphify update .` (+ `--force`, если узлов стало меньше).
- [ ] После обновления — `graphify check-update .` и `graphify god-nodes` для sanity-check.
- [ ] Если задача читающая и код не менялся — `update` не нужен.
