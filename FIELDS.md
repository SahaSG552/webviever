# FIELDS.md — соответствие API БАЗИС → model.xml (аудит 2026-10-16, bazis-api.d.ts 12249 строк)

Выгружается `export_model_xml.js`, читается `src/parse.js`, пишется обратно `src/modelxml.js`.
Неизвестные теги/атрибуты не теряются: `parse.js` кладёт их в `node.extra[]`, сериализатор пишет обратно.

## article ← (currentFileData.article: Name/Code/OrderName/ShortSign/FileType/FurnType)
| XML | Статус |
|-----|--------|
| name/code/order/shortSign/fileType | выгружается |
| количество изделий, материалы проекта, замена материалов, сечения/разрезы | НЕТ в d.ts — недоступно скриптам, только через currentFileData (внешний провайдер) |

## cut ← TFurnCut + TCutParams (d.ts:7327, d.ts:2584)
| XML | API |
|-----|-----|
| name/sign/type/front/thick | Name/Sign/CutType/FrontSide/Thickness |
| ptype/w/d/ang/r/off/off2/frag | CutType/Width/Depth/Angle/Radius/Offset/Offset2/Fragment |
| pname/psign/signformula | Name/Sign/SignFormula (Params) |
| traj/prof | Trajectory/Contour |

## panel ← TFurnPanel: thickness/front/tex/highZ/lowZ/mat(+matArt)/contour/bend/butts/cuts/plastics/holes

### holes ← THole (в `.b3d` отверстий нет — считает движок сверления)
| поле API | где в `.b3d` | измерено |
|---|---|---|
| `Position` | слоты [0..2] детали формы | в системе крепежа |
| `Direction` | слоты [3..5] (флаги, **по позиции**) | ось + знак сверла; имена плящут (`MaxZ|MinX|MinY` / `MinX|MinY|MinZ` / `MaxY|MaxZ|MinX`), **порядок слотов стабилен** |
| `Radius` | слот [6] | радиус отверстия |
| `Owner` (глубина) | слот [7] | длина сверла от детали |
| `DrillMode` | слот [8] (u8, необязателен) | `1` = сквозное, `2` = глухое, нет поля = авто (`holeDrillMode` в API) |
| форма крепежа | хеш-ссылка записи крепежа (`offset`) | **связь по ХЕШУ, не по имени** (AGENTS.md §5.1.1) |

**Правило сверления (AGENTS.md §5.3):** сверло — отрезок от детали в направлении
флага на длину `owner`; плица — `[0, th]` по толщине; отверстие есть, если
отрезок пересекает плиту ≥ `minReach` (0.9 мм) — «досягаемость сверла».
Грань входа — та, с которой сверло входит; глубина = длина отрезка в плите
(для сквозного режима = толщина панели). Деталь, стоящая внутри материала,
не сверлится (кроме сквозного режима).

**Разворот сверла (AGENTS.md §5.3.1):** деталь может стоять ровно на грани и
«смотреть» ОТ панели — тогда Базис сверлит внутрь, если у формы есть
«зеркальная» пара: та же ось, обратный знак флага, тот же радиус и тот же
`owner`, расстояние ≤ 60 мм (опция `mirrorAcross` — пара по другую сторону
панели).

**Боковое отверстие (dz = 0, AGENTS.md §5.3.2):**
* деталь **внутри** материала, сверло смотрит вглубь, сверло **короче
  расстояния до кромки**, форма — из одной детали ⇒ отверстие **от детали**,
  глубина = `owner`;
* деталь **снаружи** ⇒ вход = первое пересечение «снаружи→внутрь» по ходу
  сверла; отверстие есть, только если `owner − расстояние до входа ≥ 0.9 мм`;
  глубина отсчитывается **от точки входа** и равна `owner`.

По корпусу: **27 537 из 27 537 (полнота 100 %, точность 99.9 %)**, 23 файла из
30 — 100 % по обоим показателям; `dz` — 0 расхождений, глубина — 99.7 %.
Лишних осталось 32 (21 — «своё» отверстие фурнитуры вместо присадки: привязки
фурнитуры к панели в `.b3d` нет).

## elastic ← elasticTransformation (d.ts:10852): ObjectIsElasticBlock + LoadElasticParameters
`<elastic min/max/step><plane axis/pos/w/>` — min/max/step = sizeMin/Max/Step, planes = position/weight.
Вьювер: ресайз stretch (вес по planes) — следующим этапом. Точный ResizeObject закрыт — линейная аппроксимация.

**Измерено в `.b3d` (фаза 5, AGENTS.md §13.2):** носитель — свойство структурного объекта
(блок, класс 1005) вида `Elastic → {VersionMinor, FurnList(хэш), <список> → {Elem → {имя, число}}}`.
Имя записи = объект, задающий размер по оси («Сам решу» = «определю сам»), число = положение.
В корпусе 36 531 блок со списком, из них 100 % в состоянии «Сам решу» — настроенных
эластичных блоков нет. `sizeMin/Max/Step` и явные `axis`/`weight` плоскости в `.b3d` НЕ найдены.
Нужен один эталонный эластичный блок (выгрузка `<elastic>` из Базиса + его `.b3d`).

## materials / textures
| что | где | вывод |
|---|---|---|
| путь к текстуре объекта | `model.xml` → `matTex` (абсолютный путь) | отдаётся API — текстуру открытой модели получить можно |
| путь к текстуре в `.b3d` | — | **НЕТ**: только имя материала строкой; скан всех строк корпуса — 0 совпадений с `*.jpg/png` |
| база материалов (выгрузка) | `Bazis8\Учебная база материалов\База материалов — 2021.xml` | 6 478 материалов (Article/Name/Group/Thickness/Width/… ), **без текстур** |
| база материалов (двоичная) | `Bazis8\Учебная база материалов\*.FDB` | 203 пути к текстурам (`LDSP\Egger\…`); свой формат, не Firebird |
| изображения | `Bazis8\Текстура\` | сами .jpg/.png/.bmp |
| API перечисления базы | `materialData` | **нет** (только диалоги выбора) ⇒ нужен свой разбор БД + мост «имя материала → файл текстуры» |

## elastic/furniture (не выгружается, план)
- TFurnitureInfo: FileName + Params (TParamFastener) + FindDatumMode — добавить `<fast file/datum/params>`
- MountParams.boxSize — параметрические секции

## parametric furniture ← Fasteners.config (фаза 5, AGENTS.md §13.4)
Двоичный каталог в XBS-подобном формате (как `.b3d`): заголовок 17 Б, далее пул имён
записями `[u32][ASCII-имя]` (65 имён), затем двоичные данные записей. Пул = **схема
параметрической фурнитуры**: `Fix/File/Name/Path/Size` (привязка к файлу),
`Plane1/Plane2/Thick1/Thick2` (**секущие плоскости и толщины**), `Value/Length`,
`Percent/Elements/Fastener/MinWidth`, `PrimStep/AdditStep/EndIndent/Fasteners/FurnCount/Furniture`,
`MinLength/HingeOffset/Plane1Holes/Plane2Holes/StartIndent`, флаги `UseFragPath/…/CheckIntersection`.
Второй пул (на 284 015 Б) — свойства объектов (`FileType, FurnType, UseInCNC, DatumMode,
ExtraInfo, LDistance, Thumbnail, RotationList, MakeAsmDrawing, MakeExplodedView` — те же имена,
что в записях `.b3d`). Слой записей данных ещё не декодирован.

## trajbody ← T2DTrajectoryBody (d.ts:871) — «тело по траектории», класс 2001
| что | API | в `.b3d` | в `model.xml` |
|---|---|---|---|
| контур (профиль сечения) | `Contour2D: T2DElemList` | blob'а записи (второй из двух, меньший по габариту) | `<prof ccw="…">` |
| траектория | `Trajectory2D: T2DElemList` | blob'а записи (первый из двух, крупный) | `<traj ccw="…">` |
| материал | `Material` / `MaterialName` | строка с `\r` (марка\рАрт) | `<body mat="…" matArt="…">` |
| габарит | `GMin`/`GMax`/`GSize` | — (считается протяжкой) | `gmin`/`gmax`/`gsize` |

Имена полей blob'ов пляшут от файла к файлу (`F1048475340/DateTime`,
`F1057997087/Document`, `F1134187237/DateTime`, `F1565761041/FixedPos`) ⇒ разделяем
по габариту (`roles.js → trajBodyOf`). Геометрия протяжки и измеренные правила —
AGENTS.md §14. В корпусе 20 тел: LMRF191D1 — 10, MEBCOM1246 — 2,
MEBCOM1068D2 — 2, АР261 — 6.

