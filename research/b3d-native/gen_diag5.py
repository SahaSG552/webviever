# -*- coding: utf-8 -*-
"""Генератор diag-native5.b3d — матрица сторона/знак для карманов + контроль.

Панель 600×720×16. Четыре кармана Type2 D20 глубиной 5 — по одному в углу,
каждый со своей комбинацией (знак Thickness, тег Front):

  угол            центр круга   Thickness   Front tag   имя
  A левый-низ     (60, 60)      +5          1           КармA плюс-F1
  B правый-низ    (540, 60)     +5          2           КармB плюс-F2
  C левый-верх    (60, 660)     -5          1           КармC минус-F1
  D правый-верх   (540, 660)    -5          2           КармD минус-F2

Контрольный паз Type0 400×32×8 вдоль X, entryZ=0 (от грани Z=0), y=300..332.

Присадки: 4 отдельных крепежа, глухое Ø5 depth 12 сверху (Dir 0,0,-1),
def holes ЛОКАЛЬНЫЕ (0,0,0) в СК datum, datum = позиция крепежа на верхней
грани (z=T) в углах (20,20)/(580,20)/(20,700)/(580,700), имена ШТЫРЬ-A..D.

Ожидание в Базисе: панель, паз 400х32х8, четыре кармана D20 — по отчёту
пользователя определяем, какая комбинация даёт карман НА ЛИЦЕВОЙ грани
и какая на обратной, и с какой стороны Базис считает «лицо».
"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from native_doc import DocBuilder, native_face_groove

T = 16.0

b = DocBuilder("ТЕСТ-NATIVE5")

groove = native_face_groove(T, (150.0, 300.0, 550.0, 332.0), entryZ=0.0, depth=8.0)

corners = [
    ("A", (60.0, 60.0), +1, 1),
    ("B", (540.0, 60.0), +1, 2),
    ("C", (60.0, 660.0), -1, 1),
    ("D", (540.0, 660.0), -1, 2),
]

cuts = [b.cut_type0(groove)]
for tag, (cx, cy), sign, front in corners:
    op = {"circle": (cx, cy, 10.0), "depth": 5.0, "entryZ": 0.0}
    name = "Карм%s %s-F%d" % (tag, "плюс" if sign > 0 else "минус", front)
    cuts.append(b.cut_type2(name, "тест5", op, T, thick_sign=sign, front_tag=front))

panel = b.panel(
    "ТЕСТ-NATIVE5 панель", "1", 600, 720, T, "ЛДСП 16\rАрт.Тест16",
    position=(0.0, 0.0, 0.0),
    cuts=cuts,
)

hw_positions = [
    ("A", (20.0, 20.0, T)),
    ("B", (580.0, 20.0, T)),
    ("C", (20.0, 700.0, T)),
    ("D", (580.0, 700.0, T)),
]
hws = []
for tag, pos in hw_positions:
    hws.append(b.add_hardware(
        "ШТЫРЬ-" + tag,
        [{"entry": (0.0, 0.0, 0.0), "direction": (0, 0, -1), "diameter": 5.0, "depth": 12.0, "through": False}],
        position=pos,
    ))

blk = b.block("ТЕСТ-NATIVE5 корпус", [panel] + hws)

out = r"E:\Работа\YandexDisk\CNC\_diag-basis\diag-native5.b3d"
b.write(out, 600.0, 720.0, 16.0)
print("written", out)

# самопроверка: чтение + структура
from bz85w import ModelFile
mf = ModelFile.read(out)
model = mf.document.child("Model")
blk2 = model.children[1]
objs = blk2.child("Objs")
print("block objs:", [(c.key, c.get("Type"), c.get("Name")) for c in objs.children])
pan = objs.children[0]
cuts2 = pan.child("Cuts")
for c in cuts2.children:
    print("cut:", c.get("Name"), "Type=", c.get("Type"), "Thick=", c.get("Thickness"),
          "Front tag=", c.child("Front").tag if c.child("Front") else None)
furn = mf.document.child("FurnList")
for f in furn.children:
    print("furn def:", f.key, f.get("Name"), "DatumMode=", f.get("DatumMode"),
          "holes:", len(f.child("Holes").children),
          "bbox:", [round(f.get(k), 1) for k in ("MinX", "MinY", "MinZ", "MaxX", "MaxY", "MaxZ")])
for o in objs.children:
    if o.get("Type") == 3001:
        print("holder:", o.get("Name"), "FastID=", o.get("FastID"),
              "Trans=", [round(o.child("Trans").get(k), 1) for k in ("X", "Y", "Z")])
