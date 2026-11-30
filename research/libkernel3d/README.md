# REA: LibKernel3D.dll — декомпиляции TriData (2026-11)

Бинарник: `C:\Program Files\BazisSoft\Bazis\LibKernel3D.dll` (2026-09, x64 PE,
ImageBase 0x400000, .text VA 0x401000 ↔ file 0x400), sha256
`1adb96bd…fb106c`. Это Delphi-бинарник; published-методы найдены по таблице
методов (перед именем лежит 8-байтный код-указатель).

Декомпилировано Ghidra headless 12.1.4 (`-noanalysis` + создание функций
по адресам, скрипт `ghidra-DecompTri.java`). Рабочая копия анализа: `C:\tmp\b3drea`
(проект Ghidra `proj` — можно переиспользовать: `-process LibKernel3D.dll`).

## Карты адресов

| VA | что это |
|---|---|
| 0x12A75B0 | обёртка LoadTriData №1 → 0x12a9dd0 |
| 0x12A74C0 | обёртка LoadTriData №2 → 0x12aa140 |
| 0x12A7770 | обёртка SaveTriData №1 → 0x12aa660 |
| 0x12A7700 | обёртка SaveTriData №2 → 0x12aa930 |
| 0x12a9dd0 / 0x12aa140 | загрузчики: тегированный / плоский поток |
| 0x12aa660 / 0x12aa930 | писатели: тегированный / плоский поток |
| 0x8692e0 / 0x8686c0 | write/read «9 троек × 12 байт» (маркеры B3 AE + u32) |
| 0x869440 / 0x8695d0 | write/read матрицы (AB + 128 байт) |
| 0x8678d0 / 0x8675c0 | write/read строки (A0 = пустая, A3 + u32 len + UTF-16) |
| 0x867880 / 0x867580 | write/read u32 (A2 + 4 байта) |
| 0x867660 / 0x867440 | write/read bool (A4 = истина, A5 = ложь) |
| 0x823590 / 0x8234a0 | писатель/читатель u32 плоского варианта |
| 0x1313380, 0x1325910, 0x13129c0 | XML-сериализаторы, вызывающие SaveTriData |
| 0x1324a80 | XML-загрузчик (свойство → строка → память → LoadTriData) |

## Как запускать повторно (headless, без REA MCP)

```bat
set GHIDRA=C:\Users\User\.config\opencode\tools\ghidra_12.1.4_PUBLIC
set JAVA=C:\Users\User\.config\opencode\tools\jdk-21.0.12.1+1\bin
"%GHIDRA%\support\analyzeHeadless.bat" C:\tmp\b3drea proj -process LibKernel3D.dll ^
  -noanalysis -scriptPath C:\tmp\b3drea ^
  -postScript DecompTri.java C:\tmp\b3drea\<выход>.c 0x<VA1> 0x<VA2>
```

Выводы по формату — `docs/agents/unknown-log.md` §L4.1. Открытие одного
функционального адреса: указывать VA как есть (Ghidra уже с базой 0x400000).

## Дополнение (2026-11-30): TFastener / def FurnList

Класс def FurnList = `TFastener` (unit Fasteners). Поля — по RTTI-таблице:
FDatumMode байт @0x2b8 (TFastenerDatumMode), FParamType байт (@0x2fc,
TParamFastType), FSalonType байт (TSalonFastType sftNone/Custom/Handle/Leg),
FParamOffset Double и т.д. Методы (published-таблица): SaveToXml 0x1313380,
LoadFromXml 0x130fd10, SaveToXBS 0x13129c0, LoadFromXBS 0x130fa20,
CalcHolesPlacement 0x130e680, MakeFromHoles 0x1311330, MakeFromModel 0x1311fa0,
DrillHoles 0x130f200/0x130f090. Декомпиляция SaveToXBS/LoadFromXBS/
CalcHolesPlacement — `decomp-fastener-xbs.c`.

Перечисления (RTTI, len-префиксованные shortstring-и в .text):
- TFastenerDatumMode @0x126fd78: fdmNone/fdmFace/fdmFaceFace/fdmFaceButt/
  fdmFaceEdge/fdmParallelFaces/fdmBox/fdmJoint (0..7);
- TParamFastType @0x12fe448: pftNone/pftScrew/pftMiniFix/pftPin/pftHinge/
  pftHole/pftBlindHole/pftLCorner/pftShelfPin/pftDblMiniFix/pftKnobHandle/
  pftCabHandle/pftHinge180/pftJoint/pftBox (0..14);
- THoleDrillMode @0x12fe6d0: hdmAutomatic/hdmThrough/hdmBlind.

Выводы — docs/agents/unknown-log.md §L18. Приём: искать ASCII
«T<ИмяПеречисления>» в DLL, члены идут следом как shortstring-и; тип поля
класса — по таблице полей ([len][имя] 02 00 00 [ptr типа][offset]).
