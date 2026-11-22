# План развития движка скриптов БАЗИС

Документ фиксирует состояние на текущем прогоне корпуса и порядок работ.
Это не замена `script-engine.md`: здесь — разрыв между «уже работает» и
«нужно для боевых скриптов», с этапами, файлами, тестами и критериями приёмки.

## 1. Факты текущего прогона

Инструмент: `node tools/scripts.battle-all.mjs --out tmp/battle-summary-current.md`
(модель `public/samples/Test.b3d`, режим разведки `--probe`).

| показатель | значение |
|---|---|
| всего скриптов | **261** |
| выполнено без ошибок | **169** |
| с ошибкой | **92** |
| уникальных отсутствующих глобалов/членов namespace | **13** |

Разбор 92 ошибок по первопричине:

| группа | скриптов | что именно |
|---|---:|---|
| `Action.Properties` | **51** | `Cannot read ... NewCombo/NewNumber/NewGroup/NewString/NewMaterial/NewBool/NewFurniture/NewSelector/NewImage/Load` |
| та же природа, другой корень | **2** | `ОБУЧЕНИЕ/Меню.js`, `Панели по списку.js` — `Properties`/`Action.Properties` |
| остаточные model/API | **29** | `confirmation`, `border3D`, `information`, `General`, `AngleX/Y/Z`, `FindComponent`, `GabMax`, `AssignedColors`, `a3SelectByMat`, `PositionX`, `ObjLength` и др. |
| файлы/данные | **4** | `map.csv`, `test.csv`, `CutEdge.xml`, отсутствующая папка `Спецификации и фасады_базис` |
| прочее | **5** | `CreateForm/FileControl`, неинициализированные переменные, `Count` |
| синтаксис/исходник | **1** | `Кабанизм/111.js` (в файле HTML/мусор, не API) |

**Главный вывод:** самый большой единичный прирост даёт не «ещё один метод
модели», а **полноценная панель свойств скрипта** (`Action.Properties`) —
53 скрипта. После неё имеет смысл добирать model/API по остатку отчёта.

**После этапов 1–5 (2026-11-21):** прогон `--no-probe` —
**213** выполнено, **48** с ошибкой, **0** уникальных отсутствующих глобалов.
Из пробелов ушли `Action.Properties`, `ActiveMaterial`, `fto*`, интерактивные
`Action.OnMove/OnClick/Pos3/ShowPoints/ShowEdges/Get3DObject`, `Contour.Rounding`,
`Contour.Symmetry`, `UI.dialogs.*`, `cxEditBorderStyle`/`cxCheckBoxState`.
Остались скрипт-специфичные вещи (COM/Excel, ADODB.ini, пустое выделение,
отсутствующая папка `Спецификации и фасады_базис`) — не отсутствие API.
Глубокий разбор каталогов — `docs/agents/catalog-plan.md`.

## 2. Что уже реализовано и что это меняет

Уже есть и переиспользуется:

- синхронный realm (`node:vm`/iframe), `include`, `system.require`, кодировки;
- виртуальная ФС, монтирование настоящих папок, чтение/запись, zip-выгрузка;
- `Model`, `Action` (частично), `currentFileData`, панели/крепёж/пазы/кромки,
  сверление, профили/тела, история, `GetEdge`, `system.requestFolder`;
- VCL-формы `UI.components.*`, `NewForm`, `NewButtonInput`, `NewFloatInput`,
  `NewButtMaterialInput`, контролы `Form/Label/Button/CheckBox/TextEdit/
  ComboBox/ListBox/GroupBox/ScrollBox/StringGrid`;
- `Action.Finish/Continue/Commit/Cancel` с жизненным циклом операции:
  `Continue` оставляет панель открытой, `Commit` — промежуточное состояние,
  `Finish` вызывает `OnFinish`/закрывает/пишет одну запись истории,
  `Cancel` откатывает к снимку до операции;
- свойства модели (`Panel`, `Butt`, `Cut`, `Hole`, `MaterialData`), история
  скрипта и точечная синхронизация сцены.

Чего ещё нет:

1. ~~`Action.Properties` и модели свойств-контролов~~ — готово
   (`api/properties.js`, `property-xml.js`, `ui/property-panel.js`).
2. ~~Встраивания свойств скрипта в панель «Свойства»~~ — готово: `#info`
   временно занят деревом, выделение запоминается, после Finish/Cancel
   восстанавливается прежняя панель.
3. ~~`Properties.Load/Save` XML в формате Базиса~~ — готово, включая
   Load/Save у группы и сохранение незнакомых полей.
4. ~~Callback-жизненного цикла свойств и `OnFinish`~~ — готово;
   интерактивные `Action.OnMove/OnClick/Pos3/ShowPoints/ShowEdges` — готово.
5. ~~Базовых материалов/фурнитуры как значений свойств~~ — готово
   (`SetActive`, `ActiveMaterial`, XML, picker'ы); глубокий каталог —
   `catalog-plan.md`.
6. ~~Интерактивной расстановки~~ (`Action.OnMove/OnClick/Pos3/ShowPoints/
   ShowEdges/Get3DObject`) — готово: точка/объект под курсором, OnMove/OnClick
   в realm, клик не меняет выделение модели.
7. ~~Точного требования «папке нужна запись» и миграции read-only доступов~~ —
   готово (этап 1).

## 3. Разбор дефекта `Фасады_сохранить.js`

Скрипт формирует путь:

```js
var specsDir = CONFIG.yandexdisk + CONFIG.specsRel;
var dirs = fs.readdirSync(specsDir, {withFileTypes: true});
...
fs.mkdirSync(specsDir + rangeName, {recursive: true});
modelIOOperations.SaveModelToFile(b3dPath);
```

Правильный путь доступа:

```text
E:/Работа/YandexDisk/Спецификации и фасады_базис
```

Причины старого поведения:

1. `fs-scan.js` добавлял `CONFIG.yandexdisk` как самостоятельный абсолютный
   литерал. В результате в подсказках появлялся корень
   `E:/Работа/YandexDisk`, хотя фактически он используется только как префикс
   `specsDir`.
2. Папка из редактора параметров (`⚙`) подключалась **всегда только на
   чтение**: `access-editor.js` вызывает `onPickFolder(prefix)`, а панель в
   `openParams()` делает `pickFolderHandle('read')` и
   `mountFolder(..., false)`. Поэтому строка «· только чтение» — не случайность
   браузера, а наша логика.
3. `showMissing()` при нехватке доступа, наоборот, уже просит `readwrite`.
   Два пути подключения папки ведут себя по-разному.

Уже исправлено:

- `fsNeeds()` различает путь, который **читается напрямую**, и путь, который
  является только префиксом более точного. Корень больше не предлагается для
  `Фасады_сохранить.js`; остаётся только
  `E:/Работа/YandexDisk/Спецификации и фасады_базис`.

Осталось спроектировать и реализовать:

- требование записи для конкретной папки (а не «все папки readwrite»);
- выбор режима в редакторе параметров;
- повторный запрос `readwrite` для уже сохранённой read-only записи;
- проверку, что `SaveModelToFile`, `mkdirSync`, `writeFileSync`,
  `Properties.Save` действительно доходят до диска.

## 4. Целевая архитектура панели свойств

### 4.1. Слои

| слой | файл (предлагаемый) | ответственность |
|---|---|---|
| модель свойств | `src/scripts/api/properties.js` | дерево `PropertyItem`, `Value/Name/ItemIndex/Visible/Enabled/ReadOnly/Store`, вложенные `New*`, `Clear`, `Count`, `[i]`, `Load/Save/AbsolutePath`, `SetActive` |
| XML | `src/scripts/property-xml.js` | разбор/запись `<Options><Items><Item ...>` побайтово по смыслу, без DOM-зависимости |
| DOM-панель | `src/scripts/ui/property-panel.js` | встраивание в `#info`, строки `label/control`, группы, кнопки, picker'ы, закрытие/восстановление |
| контролы свойств | `src/scripts/ui/property-controls.js` | Number/String/Bool/Combo/Material/Butt/Furniture/Selector/Image/Group |
| мост в `Action` | `src/scripts/runtime.js` + `src/scripts/api/model.js` | `Action.Properties`, `Action.OnFinish`, жизненный цикл операции |
| хост панели | `src/main.js` | временно подменить содержимое `#info`, вернуть прежнее, не дать `showInfo()` затереть скрипт |

`PropertyItem` не обязан быть VCL-контролом из `ui/controls.js`: у него другая
семантика (`Value`, `Store`, `ItemIndex`, `ChildrenEnabled`). Лучше отдельная
модель, а `ui/dom.js` не менять без необходимости.

### 4.2. API, который реально используют скрипты

По корпусу (приблизительные счётчики вхождений):

| метод/свойство | вхождений | семантика |
|---|---:|---|
| `NewCombo(name, 'A\nB')` | ~339 | `Value` — выбранная строка, `ItemIndex` — индекс |
| `NewNumber(name, value?)` | ~306 | `Value` — число; `Name` — подпись, у дочерних иногда значение |
| `NewString(name, value?)` | ~167 | `Value` — строка |
| `NewButton(name)` | ~142 | `.OnClick`, кнопка в панели; `Action.Finish` обычно в обработчике |
| `NewMaterial(name)` | ~121 | `Value` — объект материала (`Name/Thickness/Width`), `SetActive()` |
| `NewFurniture(name)` | ~90 | `Value` — объект фурнитуры/параметров; `.Mount*` в скрипте |
| `NewBool(name, value?)` | ~87 | `Value`/`Checked` — bool |
| `NewGroup(name)` | ~85 | контейнер, `Visible`, `Enabled`, `Expanded`, `ChildrenEnabled`, `OnChange` |
| `NewButt(name)` | ~63 | материал кромки, `Value` — объект кромки |
| `NewImage(name, file?)` | ~24 | изображение-превью, не влияет на модель |
| `NewSelector(name)` | ~9 | выбор файла/значения, `OnClick` |

Корневые:

```js
Properties = Action.Properties;
Properties.Load(file);
Properties.Save(file);
Properties.AbsolutePath();
Properties.OnChange = fn;
```

Вложенные:

```js
var g = Properties.NewGroup('Корпус');
var n = g.NewNumber('Ширина', 500);
n.Value; n.Name; n.Visible = false; n.Enabled = false;
n.Store = false; n.Expanded = false; n.ChildrenEnabled = true;
n.OnValueChange = fn; n.OnChange = fn;
n.NewBool(...); n.NewNumber(...); n.NewCombo(...);
g.Clear(); g.Count; g[0];
```

Особые случаи из боевых скриптов:

- `SelfCount[i].Name` используется как **значение** у динамических числовых
  строк (`Полки.js`), поэтому нельзя жёстко считать `Name` только подписью;
- `SelfCount[i][0].Value` — доступ к дочернему элементу по индексу;
- `PolkaVs.ChildrenEnabled = ...` включает/выключает всех детей;
- `Store = false` — не сохранять в XML;
- `ReadOnly`/`Visible`/`Enabled` в XML пишутся как `Y/N`;
- `Combo.Value` и `ItemIndex` должны быть согласованы;
- `Material/Butt/Furniture` в XML — вложенный объект `<Value><Name>…
  <Thickness>… </Value>`, а не строка.

### 4.3. XML

Формат — обычный `<Options>`:

```xml
<Options>
  <Items>
    <Item Name="Корпус">
      <ReadOnly>Y</ReadOnly>
      <Items>
        <Item Name="Ширина"><Value>1900</Value></Item>
        <Item Name="Материал">
          <Value><Name>ЛДСП</Name><Thickness>16</Thickness><Width>-1</Width></Value>
        </Item>
      </Items>
    </Item>
  </Items>
</Options>
```

Требования:

- читать/писать `Value`, `ItemIndex`, `Visible`, `Enabled`, `ReadOnly`,
  `Store`, вложенные `Items`, материал/кромку/фурнитуру;
- `Load` ищет файл как ФС Базиса: от папки скрипта, затем по имени в
  подключённых папках; отсутствие файла — не ошибка;
- `Save` пишет в виртуальную ФС и помечает файл «грязным» (zip/диск);
- `AbsolutePath()` — папка текущего скрипта;
- сохранять исходные поля, которые панель не понимает, чтобы не терять
  настройки, созданные Базисом.

### 4.4. Встраивание в панель «Свойства»

Поведение как в Базисе:

1. Скрипт впервые обращается к `Action.Properties` или вызывает
   `Action.Continue()` — панель «Свойства» временно показывает дерево свойств
   скрипта вместо свойств выделенного объекта.
2. Прежнее содержимое `#info` и текущий `infoNode` сохраняются.
3. Пока активна панель скрипта, `showInfo()` не перерисовывает `#info`
   (иначе выбор объекта затрёт параметры).
4. Заголовок/шапка панели получает контекст «Параметры скрипта: <имя>» и
   действие закрытия через `addPanelAction('info', …)`.
5. `Action.Finish()` / кнопка «Применить»:
   - вызвать `Action.OnFinish`, если задан;
   - выполнить `Properties.Save`, если скрипт этого ждёт;
   - закрыть панель;
   - восстановить прежнее содержимое «Свойств»;
   - зафиксировать одну запись истории.
6. `Action.Cancel()` / закрытие без применения:
   - откатить модель к снимку до операции;
   - восстановить «Свойства»;
   - записи истории не создавать.
7. `Action.Commit()`:
   - зафиксировать промежуточное состояние модели;
   - панель не закрывать;
   - не создавать вторую запись истории.

Точную семантику `×` (Finish vs Cancel) нужно проверить на реальном Базисе;
до проверки безопаснее: `×` = Cancel с подтверждением, если были изменения.

### 4.5. Интерактивный режим `Action`

Свойства — только половина. В корпусе:

- `OnFinish` — 37 скриптов;
- `OnMove` — 37;
- `OnClick` — 21;
- `Action.Pos3` — 18;
- `ShowPoints` — 37;
- `Commit` — 36;
- `Continue` — 51;
- `Cancel` — 16.

Нужно ввести состояние операции:

```text
idle -> running -> (interactive?) -> committed -> finished
                         |              |
                         +-> cancelled -+
```

Правила:

- `run()` больше не обязан закрывать операцию сразу, если скрипт вызвал
  `Action.Continue()` или создал `Action.Properties`;
- `Action.Continue()` — «оставить операцию открытой», не блокировать браузер;
- `Action.Finish()` — завершить, вызвать `OnFinish`, закрыть панель,
  зафиксировать историю;
- `Action.Cancel()` — откатить к `before`, закрыть без записи;
- `Action.Commit()` — зафиксировать текущее состояние, панель оставить;
- `Action.OnMove`/`OnClick`/`Pos3` — провайдер курсора/точки в 3D; на move
  вызывать обработчик в realm с актуальной точкой в ГСК;
- `ShowPoints`/`ShowEdges`/`Hint` — управление оверлеями вьювера;
- `GetEdge` уже реализован; его сессия должна сосуществовать с открытой
  операцией, а не сбрасывать её.

## 5. Доступ к файлам: запись, а не только чтение

### 5.1. Модель требований

Расширить `src/scripts/fs-scan.js`:

```js
fsNeedsDetailed(source) -> [
  { path: 'E:/.../Спецификации и фасады_базис', writable: true, reasons: ['write'] },
  { path: 'E:/.../params', writable: false, reasons: [] }
]
```

- `writeFileSync`, `appendFileSync`, `mkdirSync`, `unlinkSync`, `renameSync`,
  `createWriteStream`, `system.writeTextFile`, `modelIOOperations.SaveModelToFile`,
  `Action.Properties.Save` → `writable: true`;
- чтение — `writable: false`;
- если один путь встречается и на чтение, и на запись — итог `writable: true`;
- путь, покрытый родительским writable-монтированием, не требует отдельного
  запроса;
- read-only монтирование **не** покрывает write-потребность (`filterUncoveredDetailed`).
- если аргумент записи неразрешим (`paramsPath('done')`, `b3dPath`), помечаем
  на запись уже разрешённые абсолютные переменные — точные папки из конфига,
  а не «молча read-only».

### 5.2. Редактор параметров

- у каждой строки — режим «только чтение» / «чтение и запись»;
- при добавлении папки — выбор режима, а не всегда `read`;
- для скрипта, который пишет, по умолчанию предлагать `readwrite`;
- если сохранённая запись `readonly`, но скрипт требует запись — показать
  «Нужна запись» и кнопку «Разрешить запись» (повторный `requestPermission`
  с `readwrite`);
- в журнале и в списке монтирований явно писать, что доступно.

### 5.3. Панель «не хватает доступа»

- строка пути показывает требование: «чтение» / «чтение и запись»;
- кнопка «Подключить…» сразу просит нужный режим;
- после подключения проверять не только префикс, но и `writable` для
  write-потребностей;
- `Фасады_сохранить.js` после подключения папки должен создать диапазон,
  проект и `.b3d`, а не молча оставить файлы в zip.

## 6. Этапы работ

### Этап 0. Базовая линия и защита от регрессий (S)

- зафиксировать отчёт `tmp/battle-summary-current.md` как baseline;
- добавить в `scripts.battle-all.mjs` разметку «первая ошибка относится к
  `Action.Properties`»;
- тест на `fsNeeds` для `Фасады_сохранить`: только точная папка, без корня;
- тест на write-потребность `SaveModelToFile`/`mkdirSync`.

**Готово, когда:** baseline воспроизводится одной командой; путь
`Фасады_сохранить` не содержит `E:/Работа/YandexDisk`.

### Этап 1. Доступ на запись (S/M) — код готов

- `fsNeedsDetailed` + `reasons` (`writeFileSync`, `mkdirSync`,
  `SaveModelToFile`, `writeTextFile`, …);
- режим в `access-editor.js` (`select` «только чтение / чтение и запись»),
  `onPickFolder(prefix, {writable})`, `panel.openParams` — для пишущего
  скрипта сразу `readwrite`;
- кнопка «Разрешить запись» у сохранённой read-only строки;
- `ensureAccess` перезапрашивает `readwrite`, если read-only монтирование не
  покрывает write-потребность;
- `settings.addAccess`/`rememberMount` обновляют режим существующей записи.

**Готово, когда:** `Фасады_сохранить.js` проходит путь до записи `.b3d`; в
списке доступов явно видно «чтение и запись». Осталось прогнать E2E на
реальной папке `Спецификации и фасады_базис`.

### Этап 2. Ядро `Action.Properties` (M/L) — код готов

- `src/scripts/api/properties.js` — дерево `PropertyItem`, все `New*`
  (`Group/Number/String/Bool/Button/Label/Separator/Combo/Material/Butt/
  Furniture/Selector/Image/Color`), `Count/Items/[i]/Clear/AddItem`,
  `Visible/Enabled/ReadOnly/Store/Expanded/ChildrenEnabled/CanClear`,
  `OnValueChange/OnChange/OnClick/OnActivate`, `Load/Save/AbsolutePath`
  (у корня **и** у группы);
- `src/scripts/property-xml.js` — разбор/запись `<Options>`, объектов
  `<Value><Name><Thickness>…</Value>`, сохранение `Param`/`File`/`Color` и
  прочих незнакомых полей;
- `Action.Properties` выдаётся в realm и сбрасывается на новом прогоне;
- скрипты `ОБУЧЕНИЕ/Меню.js`, `Полки.js`, `выбор.js`, `Текст.js`,
  `Выделение по маске.js` проходят прогон.

**Готово, когда:** скрипт `ОБУЧЕНИЕ/Меню.js` и `Полки.js` доходят до
создания панели и не падают на `New*`; XML round-trip сохраняет значения.
✅ выполнено.

### Этап 3. Панель в `#info` и простые сценарии (M) — код готов

- `src/scripts/ui/property-panel.js` — строки `label/control`, группы,
  Number/String/Bool/Combo/Button/Label/Separator/Color, материал/кромка/
  фурнитура, selector/image; перерисовка после обработчика;
- `src/main.js` — временно подменяет содержимое `#info`, блокирует `showInfo`
  на время операции, после Finish/Cancel возвращает прежнее выделение;
  действие закрытия — через `addPanelAction('info', …)`;
- `src/scripts/runtime.js` — `propertiesState()`, `onProperties()`, `finishAction()`,
  `cancelAction()`, `OnStart` после тела скрипта, `OnFinish` в `Finish`;
- `Action.Finish` идемпотентен: одна запись истории, `Cancel` — без записи;
- кнопка «Готово»/«Отмена» и кнопки самого скрипта работают через один
  `PropertyItem`-дерево и `#info`.

**Готово, когда:** `Полки.js`, `Установка ножек.js`,
`ОБУЧЕНИЕ/Низ/Нижний корпус.js` строят модель из панели; закрытие возвращает
обычные «Свойства»; undo/redo работают.
✅ проверено: `Полки.js` и `Нижний корпус.js` проходят прогон; E2E панели
(изменение числа, кнопка скрипта, «Готово», восстановление `#info`) — без
ошибок консоли.

### Этап 4. Материалы, кромка, фурнитура, селекторы (M/L) — код готов

- `NewMaterial`/`NewButt` — выбор из существующего моста материалов
  (`openMaterialPicker` поверх `/db/materials.json`), значения хранят
  `Name/Article/Thickness/Width/Tape/Clip`;
- `NewFurniture` — каталог фурнитуры (`openFurnitureModal`), значение несёт
  `Mount/Mount1`; пока монтаж пишет журнал — геометрия/файлы `.f3d` —
  следующий этап `catalog-plan.md`;
- `SetActive` пишет в `materialData.SetupActiveMaterial/Butt`; глобал
  `ActiveMaterial` (`Name/Article/Thickness/Width/Make`); новые панели
  наследуют активный материал (толщина/имя/артикул);
- `NewSelector`/`NewImage` — текст + безопасный fallback файла;
- `ftoVertical`/`ftoHorizontal` и `TextureOrientation` — свободные глобалы;
- XML round-trip сохраняет вложенные значения и незнакомые поля.

**Готово, когда:** свойства с материалами и фурнитурой не падают; значения
переживают `Save/Load`; модель получает выбранный материал.
✅ проверено: material/furniture picker E2E; `Aventos HF`, `Шкаф Даната4`,
`Кухонные шкафчики`, `Установка ножек` — без новых ошибок; `Труба.js`
падает на пустом выделении (`GabMax`) — это не каталог.

> Глубокий разбор каталогов (материалы/фурнитура/файлы `.f3d`, поставщики,
> правила, монтирование) — отдельный план: `docs/agents/catalog-plan.md`.

### Этап 5. Интерактивная расстановка ✅

- `Action.Pos3`, `OnMove`, `OnClick`, `ShowPoints`, `ShowEdges`,
  `Get3DObject` — реализованы (`api/model.js`, `runtime.js`, `main.js`).
- main отдаёт точку/объект под курсором, рисует маркер `ShowPoints`,
  клик с `OnClick` не меняет выделение модели.
- Открытая операция не сбрасывается при `GetEdge`/`requestFolder`.
- Тесты: `tools/scripts.action-interactive.test.mjs`,
  `tools/scripts.action-pointer.e2e.mjs`; боевые `Шкаф Даната4.js`,
  `Полки.js`, `Столешница.js` — выполнены.
- `Contour.Rounding`/`Contour.Symmetry` и `UI.dialogs.*` — в том же этапе.

**Приёмка:** скрипт с `Action.Continue()` + `OnMove` получает точку клика,
`Get3DObject` — панель, `OnClick`+`Finish` закрывает операцию.

### Этап 6. Остаточные API по отчёту (M)

Сгруппировать 29 model/API-ошибок:

- `UI.confirmation` / `confirmation` (3);
- `border3D` (2), `information` (1), `General` (1), `FindComponent` (2);
- `AngleX/Y/Z` (3), `AssignedColors`, `a3SelectByMat`, `PositionX`,
  `ObjLength`, `GabMax`, `Butts`, `AsPanel`, `IsContourRectangle`;
- `obj`/`__LITE_KD_RUNTIME_ROOT__`/`CreateForm` — не API Базиса, а
  скрипт-специфичные/устаревшие вещи: не тратить время, если не нужен
  конкретный скрипт.

**Готово, когда:** каждая реализованная группа подтверждена реальным
скриптом и тестом; отчёт `battle-all` показывает прирост без зелёных→красных.

### Этап 7. Стабилизация и документация (S/M)

- полный `node --test 'tools/*.test.mjs'`, `npm run build`;
- e2e на реальных папках и браузере;
- обновить `docs/agents/script-engine.md`, `AGENTS.md`;
- `graphify update .`;
- отдельный список известных ограничений (COM/Excel, выбор файла, VCL-тонкости).

## 7. Критерии приёмки всей программы

1. **Панель свойств**: реальные `Полки.js`, `Установка ножек.js`,
   `Шкаф Даната4.js`, `Aventos HF.js` открывают панель в «Свойствах»,
   меняют модель, сохраняют/загружают XML, закрываются с восстановлением
   обычной панели.
2. **История**: одна запись на операцию; undo/redo возвращают и модель, и
   панель не ломают; Cancel не оставляет записи.
3. **Доступ**: папка, которой нужна запись, подключается readwrite; в UI это
   видно; `Фасады_сохранить.js` пишет `.b3d` на диск.
4. **Корпус**: baseline 169 не уменьшается; property-panel-скрипты переходят
   на следующую ошибку или становятся зелёными; в отчёте нет новых
   TypeError из-за наших изменений.
5. **Безопасность/UX**: панель на токенах, без литералов цветов; значения
   из XML не вставляются как HTML; длинные деревья не подвешивают UI.

## 8. Риски и решения

| риск | решение |
|---|---|
| `OnChange` зацикливает обновление (скрипт меняет значение в обработчике) | панель не вызывает обработчик повторно; `Name`/`Clear` не шлют `OnValueChange` (иначе `Полки.js` зацикливается) |
| тяжёлые/динамические деревья (`Полки.js` создаёт десятки строк) | панель перерисовывается после события через `queueMicrotask`; DOM не трогаем на каждом `input` |
| модель меняется при открытой панели и приходит `showInfo` | `propertyHost.active` блокирует обычную отрисовку `#info` |
| `Finish` вызван несколько раз | идемпотентный `finish()` |
| read-only уже сохранён в localStorage/IndexedDB | явная миграция/повторный запрос `readwrite`, не менять разрешение молча |
| material/furniture picker недоступен (нет каталога) | fallback: текстовое значение/null + запись в журнал, скрипт не падает |
| интерактивная операция живёт долго, снимок модели дорогой | хранить один `before`; `after` обновлять по `Commit`/действиям, не клонировать на каждый `OnMove` |
| скрипт вызывает `Action.Finish` до создания свойств | `finish()` работает и без панели, как сейчас |

## 9. Порядок ближайших коммитов

1. `fs-scan`: корень только если читается напрямую (уже сделано).
2. `access-editor` + `panel`: режим записи, `onPickFolder(prefix, opts)`,
   миграция read-only.
3. `property-model` + `property-xml` + unit-тесты.
4. `Action.Properties` + простые контролы + `Action.Continue/Finish`.
5. `property-panel` в `#info` + восстановление + e2e. **(сделано)**
6. Материалы/фурнитура/селекторы. **(базовый слой сделан; глубокий каталог — `catalog-plan.md`)**
7. ~~`Action.OnMove/Pos3/OnClick`~~ — сделано; остаток — скрипт-специфичный COM/Excel и данные.
