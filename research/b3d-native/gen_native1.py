"""Генератор diag-native1.b3d — нативный документ по контракту InsightBazis.

Состав: блок(шкаф) → 1 панель 600×720×16
  - кромка на элементе 0
  - паз Type0 (нативный свип): прямоугольник 100..500 x 100..132, глубина 8, с передней грани (entryZ=0)
  - присадка (Obj/3001, FastID=1): 2 отверстия — глухое Ø5 depth 12 (сверху Z=16 вниз), сквозное Ø5
Ожидание в Базисе: панель, кромка, паз 400х32х8, конфирмат-подобный крепёж с габаритами и сверлениями.
"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from native_doc import DocBuilder, native_face_groove

T = 16.0

b = DocBuilder("ТЕСТ-NATIVE")

groove = native_face_groove(T, (100.0, 100.0, 500.0, 132.0), entryZ=0.0, depth=8.0)
pocket = {"circle": (300.0, 500.0, 10.0), "depth": 5.0, "entryZ": 0.0}  # Ø20 карман, глубина 5

panel = b.panel(
    "ТЕСТ-NATIVE панель", "1", 600, 720, T, "ЛДСП 16\rАрт.Тест16",
    position=(0.0, 0.0, 0.0),
    tex_dir=2,  # ftoVertical — проверка TexDir в живом Базисе (вертикальный рисунок)
    butts=[b.butt("Кромка ПВХ 2 мм\rАрт.Кромка2", 2.0, 19.0, 0)],
    cuts=[b.cut_type0(groove), b.cut_type2("Карман D20", "тест", pocket, T)],
)

# деф-отверстия — ЛОКАЛЬНЫЕ в СК datum присадки (контракт Базиса),
# datum = первое отверстие; мир отверстия = position ⊕ hole
hw = b.add_hardware(
    "1", [
        {"entry": (0.0, 0.0, 0.0), "direction": (0, 0, -1), "diameter": 5.0, "depth": 12.0, "through": False},
        {"entry": (200.0, 260.0, 0.0), "direction": (0, 0, -1), "diameter": 5.0, "depth": T, "through": True},
    ],
    position=(100.0, 100.0, T),
)

blk = b.block("ТЕСТ-NATIVE корпус", [panel, hw])

out = r"E:\Работа\YandexDisk\CNC\_diag-basis\diag-native1.b3d"
b.write(out, 600.0, 720.0, 16.0)
print("written", out)

# самопроверка: чтение + структура
from bz85w import ModelFile
mf = ModelFile.read(out)
print("header:", mf.header.key, [c.key for c in mf.header.children])
doc = mf.document
print("document:", doc.key, [c.key for c in doc.children])
model = doc.child("Model")
print("model children:", [(c.key, c.get("Type")) for c in model.children])
blk2 = model.children[1]
objs = blk2.child("Objs")
print("block objs:", [(c.key, c.get("Type"), c.get("Name")) for c in objs.children])
pan = objs.children[0]
print("panel children:", [(c.key) for c in pan.children])
cuts = pan.child("Cuts")
for c in cuts.children:
    print("cut:", c.get("Name"), "Type=", c.get("Type"), "Thick=", c.get("Thickness"),
          "contour", len(c.child("Contour").value), "traj", len(c.child("Trajectory").value))
furn = doc.child("FurnList")
for f in furn.children:
    print("furn def:", f.key, f.get("Name"), "holes:", len(f.child("Holes").children),
          "bbox:", [round(f.get(k), 1) for k in ("MinX", "MinY", "MinZ", "MaxX", "MaxY", "MaxZ")])
