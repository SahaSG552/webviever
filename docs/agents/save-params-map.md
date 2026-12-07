# Карта параметров модели при сохранении .b3d

Каждый параметр вьюера: где живёт в памяти, как читается, куда пишется в
каждом из путей сохранения, чем контролируется. Дополнять при появлении
новых параметров — параметр без строки в этой карте считается не закрытым.

Пути сохранения (`saveB3dBytes`, src/b3d/save.js):
- **нативный** — любая правка (`dirty`) → `writeNativeB3d` (поток BZ85,
  контракт InsightBazis); это основной путь;
- **template** — без правок отдаётся исходный файл; `writeTemplateB3d`
  (патч payload) достижим только из тестов/экспортёров;
- **seed** — `writeModelB3d` (model.xml из нуля), только `sceneBytes()`
  скриптового экспорта; НЕ путь сохранения пользователя.

## 1. Параметры изделия (header контейнера)

Источник в памяти — `model.article` (заполняется при открытии:
`readHeaderArticle` — template-контейнер, `nativeToViewerModel` — нативный).

| параметр | template-контейнер | нативный header (Article, класс TFurnArticleB) | читается | пишется нат. | пишется template | verify |
|---|---|---|---|---|---|---|
| name — наименование | строка `Header` | `Article.Name` | ✅ | ✅ (article.name; фолбэк — имя файла **без** `.b3d`) | ✅ patchHeaderArticle | ✅ ошибка |
| code — артикул | строка `Name` | `Article.Code` | ✅ | ✅ (при наличии) | ✅ | ✅ ошибка |
| shortSign — префикс обозначения | строка `ShortSign` | `Article.ShortSign` | ✅ | ✅ (при наличии) | ✅ (только существующее поле) | — |
| order — заказ | строка `OrderName` | `Article.OrderName` | ✅ | ✅ (только настоящий заказ ≠ имени; синтетический «order = name» ридера не пишется) | ✅ | ✅ ошибка (мягко: пропускает «order=name») |
| fileType | `ExtraInfo` | `Article.FileType` (int) | ✅ | ✅ | вербатим (не патчится) | ✅ ошибка |
| превью PNG | blob в header | `Header.Thumbnail` | ✅ | ✅ кадр сцены | ✅ подмена | — |

* Template-патч header'а меняет **только существующие строковые поля**
  (`patchHeaderArticle`, ARTICLE_FIELDS) — новые поля не добавляются,
  иначе Базис может не прочитать шапку.
* Не хранятся (известный остаток): `Author/Subject/Enterprise/Notes/
  OrderCode/ProjectSign` (F-поля TFurnArticleB) — вьюер их не читает и не
  пишет; расширяемо по мере надобности.
* Скрипт (`SaveModelToFile`, src/scripts/api/writing.js) передаёт
  `st.article` → тот же нативный writer. У модели, созданной с нуля,
  article нет → Name = `fileName()` скрипта.

## 2. Панель (Obj/4002 нативный; записи payload — template)

| параметр | нативный канал | template-канал | verify |
|---|---|---|---|
| name, artPos, desig | `Name`/`ArtPos`/`Des` | записи payload | имя ✅ |
| uid | `ID` (writer перенумеровывает; ViewerMeta — по новым ID) | поле uid записи | — |
| pos/quat | `Trans` | Trans записи | ✅ мир |
| thickness | `Thick` | числовое поле | ✅ |
| mat, matArt | `Mat` («имя\rартикул») | строки | ✅ материал |
| front | `FrontFace` | u8-носитель (§front-tex) | ✅ |
| tex (ориентация текстуры) | `TexDir` (fto0..3; None не пишется) | u8-носитель + TexDir + угол π/2 | ✅ ошибка |
| contour | blob `Contour` | blob-поле | ✅ |
| cuts (пазы) | `Cuts` (Type 0/2, сечения, сторона — знак Thickness, Front тег 1\|2) | записи Cut | ✅ |
| butts (кромки) | `Butts` (mat/thick/width/elem/clip) | записи | ✅ clip/cutIndex |
| holes (присадка) | def FurnList Holes (СК datum) | DrillMode-формы | ✅ мир |
| suppressed обработок | **ViewerMeta** | анонимная запись меты | ✅ |
| panel.sketch (эскиз 2D) | **ViewerMeta** (JSON) | мета | ✅ |
| matColor (локальный цвет) | **ViewerMeta** | мета | ✅ ошибка |
| visible=0 | **ViewerMeta** (только 0) | мета | ✅ ошибка |

## 3. Крепёж (Obj/3001 + def FurnList)

| параметр | канал | комментарий |
|---|---|---|
| name, pos/quat, uid | `Name`/`Trans`/`ID` | ✅ verify |
| fast.drill (сверления) | def `Holes` (X/Y/Z/Dir/Radius/Depth/DrillMode) | ✅ verify (мир) |
| формы сверления | def Min/Max + Holes — вербатим | ✅ |
| fast.info (паспорт) | **файл не хранится** — восстанавливается из каталога по имени | остаток: каталог-зависимо |
| dims петель (D/H/Y…) | **не сериализуется** (правки редактора петли — локальный слой, §furniture-rules 4.3) | известная потеря |

## 4. Блоки/сборки/слои, служебные и чертёжные тела

| сущность | код нативный | комментарий |
|---|---|---|
| блок/сборка/комплект/слой | 1005/4001/4004/1002 | ✅ round-trip |
| block.elastic (секущие плоскости) | **ViewerMeta** (template — записи Elastic) | ✅ |
| block.scheme (step/stepMode/offset/count) | **ViewerMeta** (kind/axis выводятся из геометрии) | ✅ |
| габаритная рамка limits | 1001 (явная не дублируется синтетической) | ✅ |
| профили 2004 / тела 2001 / 2002 | прямая запись | ✅ |
| importmesh 10000 / paramasm 10001 / csg 1004 | TriData/Edges байт-в-байт | ✅ verify |
| чертёжные 9000/8100/6000/8001/999/1002/3000/8002/4006 | прямая запись (+TextOffset/Color) | ✅ |

## 5. Известные остаточные потери (не чинились, осознанно)

1. **dims петель** — правки в редакторе петли живут в локальном слое и не
   переживают сохранение (сверления в файле остаются формой def).
2. **TexAngle** (произвольный угол, ftoCustom=3) — вьюер хранит только 0/1/2.
3. **fast.info** — из каталога по имени: нет позиции в каталоге → паспорт пуст.
4. **F-поля Article** (author/subject/enterprise/notes/orderCode) — не читаем.
5. Толщина текстуры полотна/глоссарий кромок — рендер-слой, не параметр модели.

## Проверка карты

- `node --test tools/native-doc.test.mjs` — article/meta/tex round-trip;
- `node --test tools/b3d.viewer-meta.test.mjs` — мета template-пути;
- `verifyB3dRoundTrip` — встроенный гейт сохранения (панели/крепёж/article/meta);
- живой контроль: `node --input-type=module` — прочитать три файла
  `3969_ЛМРФ213` (базисный / скрипт / меню) и сверить `model.article`.
