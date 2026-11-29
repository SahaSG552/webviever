# SKILL: smlib-modeling — детали со структурой для БАЗИС WebViewer

Агент строит не голый BREP, а деталь/узел **со структурой модели** (дерево как у импортированных):
`model → block → panel/fast` с ЛСК, материалами, пазами, отверстиями.

Референс сборки целого шкафа (координаты, присадка через `fast.drill`, вставка
через мост, round-trip): `sample-build-shvg.mjs` рядом + разбор в
`docs/agents/model-builder.md` §9.

## Формат узла (model.xml вьювера)

```xml
<node type="block|panel|fastener" uid="N" name="Имя" artPos="Поз" desig="Обозн"
      visible="1" pos="x;y;z" quat="0;0;0;1">
  <children><node .../>...</children>
  <panel thickness="16" mat="ЛДСП 16мм" matArt="АРТ" matColor="00BBGGRR"
         front="1" tex="0" highZ="16" lowZ="0">
    <contour ccw="1">
      <e t="line" p1="x;y" p2="x;y"/>
      <e t="arc" c="x;y" p1="x;y" p2="x;y" dir="1" r="R"/>
      <e t="circle" c="x;y" r="R"/>
      <e t="list"><contour><!-- дырка --></contour></e>
    </contour>
    <cuts><cut name="" sign="" type="0" front="1" thick="0">
      <traj><!-- путь в пласте XY --></traj>
      <prof><!-- сечение: X=поперёк, Y=толщина 0..thk; ИЛИ профиль фрезы --></prof>
    </cut></cuts>
    <holes><h x="" y="" z="" dx="" dy="" dz="" d="" depth=""/></holes>
    <butts><butt elem="0" mat="" thick="" width=""/></butts>
  </panel>
</node>
```

## Правила (проверены на движке вьювера)

1. **Пазы призмовые**: сечение в (X=поперёк пути, Y=толщина 0..thk), сторона — геометрией
   (ymin≈0 → от LowZ глубиной ymax; иначе от HighZ глубиной thk−ymin). Флаг front игнорируется.
2. **Фрезерные (профиль вне [0,thk])**: верх профиля = обрабатываемая пласть,
   сторона — по front (1→HighZ). Кончик уходит вглубь на высоту профиля.
3. **Выборки** `type="2"`: prof — область в ЛСК панели, `thick>0` от LowZ, `<0` от HighZ.
4. **Отверстия**: `dz=±1` — с пласти (глубина depth), `dz=0` — торцевые.
5. **Цвета**: TColor `0x00BBGGRR`. Материалы — только из `public/db/materials.json`
   (GROUP_TYPE=2 листовые). Толщина панели = толщине листа.
6. **ЛСК**: панель строится в своей ЛСК (контур в XY, толщина +Z 0..thk),
   позиция — `pos`/`quat` узла. Мировые матрицы — только для экспорта.
7. **Смена толщины**: обработки едут за пластинами (HighZ: +Δ, середина: +Δ/2,
   сквозные: ×new/old) — см. `migratePanelThickness` в main.js.

## Проверка результата (самопроверка агента)

- Объём панели ≈ контур − вырезы (считать по формуле, сравнить с `panelDebug().volume`).
- BBOX вычитаемого тела: верх на пласти, низ = пласть − глубина.
- `isValid() === true`, тесселляция без ошибок.
- Раундтрип: `serializeModel → parseBazisXml` — дерево/имена/пазы на месте.

## Импорт результата во вьювер

Агент отдаёт: (1) STEP-скрипт smlibpy (параметрический исходник) + (2) model.xml
фрагмент `<node>` по формату выше. Вьювер: Файл → Открыть (xml) или вставка
узла в дерево (import_step — мост viewer-mcp, см. docs/VIEWER-MCP.md).
