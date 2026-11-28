"""Чистая реконструкция writer.py (InsightBazis) — сборка нативного документа.

Все поля/порядок подтверждены по pydisasm (xdis 6.3.0), python 3.12.
Контракт:
  Document{VersionMajor=25, VersionMinor=17, Estimate=blob, FurnList=[F defs], Model=[limits, *блоки], ModelParams=[string Name]}
  Header = group('Header', integer('Version',17), article)
  Панель Obj/4002: Name, ArtPos, Des, ID, Trans, Params, Mat, Thick, [TexDir/TexAngle/FrontFace], Contour, Butts, Cuts
  Кромка Butt: Mat, Thick, Width, Elem, Sign, Overhung, Allowance, Clip
  Паз Cut Type0 (нативный свип прямоугольного паза): Name, Sign, Type=0, Elem=-1, Thickness=0,
      Contour=сечение (U,абс.Z), Trajectory=одна линия (длинная сторона прямоугольника)
  Паз Cut Type2 (произвольный): Name, Sign, Type=2, Elem=-1, Thickness=(−depth если |entryZ|<1e-6 else depth),
      Contour=pocket_contour, Trajectory=U32(0), Front=False, Transform=IDENTITY
  Присадка Obj/3001: Name='Присадка [id]', ID, FastID, SalonType=0, Trans, Params
  FurnList def: group('F{fastid}', Name, FastID, DatumMode=2, ParamOffset=0, MinX..MaxZ, Holes, RotHoleIndex=-1, RotEdgeIndex=-1)
  Hole: number X,Y,Z,DirX,DirY,DirZ,Radius,Depth + integer DrillMode (1=сквозное, 2=глухое)
"""
from __future__ import annotations
import math
import struct
from bz85w import group, string, integer, number, boolean, blob, Node, ModelFile, GROUP

IDENTITY = struct.pack("<16d", 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)


def compact(v):
    import json
    if isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    return v


def properties(values: dict, notes: str = ""):
    user = group(
        "User",
        *[group("Var", string("Name", k), string("Value", compact(v))) for k, v in values.items()],
    )
    return group("Params", user, string("ObjectNotes", notes))


def quaternion(axisY, axisZ):
    """Кватернион из двух осей (x = cross(y,z)); ортонормальность 1e-6."""
    def norm(v):
        l = math.sqrt(sum(c * c for c in v))
        return [c / l for c in v]
    y = norm(axisY)
    z = norm(axisZ)
    x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]]
    # кватернион из матрицы [x y z] (столбцы)
    m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]
    tr = m[0] + m[4] + m[8]
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2
        return [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, 0.25 * s]
    i = 0 if m[0] > m[4] and m[0] > m[8] else (1 if m[4] > m[8] else 2)
    j = (i + 1) % 3
    k = (i + 2) % 3
    s = math.sqrt(1.0 + m[i * 3 + i] - m[j * 3 + j] - m[k * 3 + k]) * 2
    q = [0.0, 0.0, 0.0, 0.5 / s]
    q[i] = 0.25 * s
    q[j] = (m[j * 3 + i] + m[i * 3 + j]) / s
    q[k] = (m[k * 3 + i] + m[i * 3 + k]) / s
    # порядок (x,y,z,w) → (Rx,Ry,Rz,Rw)
    return q


def transform(position, axisY=(0, 1, 0), axisZ=(0, 0, 1)):
    q = quaternion(axisY, axisZ)
    vals = list(position) + list(q)
    return group("Trans", *[number(k, v) for k, v in zip(("X", "Y", "Z", "Rx", "Ry", "Rz", "Rw"), vals)])


# ---- контуры (bz85.py) ----

def _contour_number(v):
    v = float(v)
    return 0.0 if abs(v) < 1e-12 else v


def encode_contour(elements: list) -> bytes:
    out = [struct.pack("<I", len(elements))]
    for e in elements:
        kind = e["kind"]
        if kind == "line":
            out.append(b"\x10" + struct.pack("<4d", *[_contour_number(c) for c in (e["start"] + e["end"])]))
        elif kind == "circle":
            out.append(b"\x11" + struct.pack("<3d", _contour_number(e["x"]), _contour_number(e["y"]), _contour_number(e["r"])))
        elif kind == "arc":
            out.append(b"\x12" + struct.pack(
                "<6d", _contour_number(e["cx"]), _contour_number(e["cy"]),
                _contour_number(e["sx"]), _contour_number(e["sy"]),
                _contour_number(e["ex"]), _contour_number(e["ey"])) + bytes([1 if e.get("cw") else 0]))
        else:
            raise ValueError(kind)
    return b"".join(out)


def line_contour(points, closed=True):
    pts = [list(map(_contour_number, p)) for p in points]
    elements = []
    n = len(pts)
    rng = range(n if closed else n - 1)
    for i in rng:
        a = pts[i]
        b = pts[(i + 1) % n]
        elements.append({"kind": "line", "start": a, "end": b})
    return elements


def circle_contour(x, y, r):
    return [{"kind": "circle", "x": x, "y": y, "r": r}]


def pocket_contour(operation: dict) -> list:
    if operation.get("contourElements"):
        return operation["contourElements"]
    if "circle" in operation:
        x, y, r = map(float, operation["circle"])
        if r <= 0 or not all(map(math.isfinite, (x, y, r))):
            raise ValueError("Invalid circular pocket")
        return circle_contour(x, y, r)
    if "rect" in operation:
        x0, y0, x1, y1 = map(float, operation["rect"])
        points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    else:
        points = [list(map(float, p)) for p in operation["contour"]]
        if len(points) > 1 and points[0] == points[-1]:
            points.pop()
    if len(points) < 3 or any(
        abs(points[i][0] - points[(i + 1) % len(points)][0]) < 1e-9
        and abs(points[i][1] - points[(i + 1) % len(points)][1]) < 1e-9
        for i in range(len(points))
    ):
        raise ValueError("Invalid pocket polygon")
    area = sum(
        points[i][0] * points[(i + 1) % len(points)][1] - points[(i + 1) % len(points)][0] * points[i][1]
        for i in range(len(points))
    ) / 2
    if abs(area) < 1e-8:
        raise ValueError("Zero-area pocket polygon")
    return line_contour(points)


def groove_sign(width, depth):
    def dimension(v):
        s = f"{float(v):g}"
        return s
    return "Паз " + dimension(width) + "х" + dimension(depth)


# ---- паз Type0 (нативный свип) ----

def native_face_groove(t, rect, entryZ=0.0, depth=8.0, eps=1e-7):
    """rect=(x0,y0,x1,y1) в СК панели; сечение (U, абс.Z); N=(-dy,dx)."""
    x0, y0, x1, y1 = map(float, rect)
    if abs(x1 - x0) >= abs(y1 - y0):
        axis = 0
        width = y1 - y0
        trajectory = [{"kind": "line", "start": [x0, y0], "end": [x1, y0]}]
    else:
        axis = 1
        width = x1 - x0
        trajectory = [{"kind": "line", "start": [x0, y1], "end": [x0, y0]}]
    if abs(entryZ) < eps:
        z0, z1 = 0.0, depth
    else:
        z0, z1 = t - depth, t
    section = [[0.0, z0], [width, z0], [width, z1], [0.0, z1]]
    return {
        "sign": groove_sign(width, depth),
        "width": width,
        "depth": depth,
        "section": section,
        "trajectory": trajectory,
        "rect": rect,
        "coordinateContract": "section U, panel absolute Z; N=(-dy,dx)",
        "nativeCutType": 0,
        "contour": encode_contour(pocket_contour({"contour": section})),
        "trajBlob": encode_contour(trajectory),
    }


# ---- сборка ----

def native_surface_fields(tex_dir=None, tex_angle=None, front_face=0):
    out = []
    if tex_dir is not None and tex_dir != "none":
        out.append(integer("TexDir", tex_dir))
    if tex_angle is not None and abs(tex_angle) > 1e-10:
        out.append(number("TexAngle", tex_angle))
    out.append(integer("FrontFace", front_face))
    return out


def limits_node(width, height, depth):
    return group(
        "Obj",
        integer("Type", 1001),
        string("Name", "Габаритная рамка"),
        integer("ID", 1),
        integer("Color", 65280),
        group("Params"),
        number("Width", width),
        number("Height", height),
        number("Depth", depth),
        number("GridSize", 0),
        number("LDistance", 200),
    )


class DocBuilder:
    def __init__(self, model_name):
        self.model_name = model_name
        self.nextid = 2
        self.definitions = []
        self.assemblies = []

    def block(self, name, objects, purchased=False):
        children = [
            integer("Type", 4001 if purchased else 1005),
            string("Name", name),
            string("Des", name),
            integer("ID", self.nextid),
            properties({}),
        ]
        if not purchased:
            children.append(number("JointLength", 0))
        children.append(group("Objs", *objects))
        node = group("Obj", *children)
        self.nextid += 1
        self.assemblies.append(node)
        return node

    def panel(self, name, artpos, w, h, t, material, *, position=None, axisY=(0, 1, 0), axisZ=(0, 0, 1),
              contour=None, butts=(), cuts=(), tex_dir=None, tex_angle=None, front_face=0, props=None):
        oid = self.nextid
        self.nextid += 1
        children = [
            integer("Type", 4002),
            string("Name", name),
            string("ArtPos", str(artpos)),
            string("Des", ""),
            integer("ID", oid),
        ]
        if position is not None:
            children.append(transform(position, axisY, axisZ))
        children.append(properties(props or {}))
        children.append(string("Mat", material))
        children.append(number("Thick", t))
        children.extend(native_surface_fields(tex_dir, tex_angle, front_face))
        children.append(blob("Contour", encode_contour(contour or line_contour([[0, 0], [w, 0], [w, h], [0, h]]))))
        children.append(group("Butts", *butts))
        children.append(group("Cuts", *cuts))
        return group("Obj", *children)

    def butt(self, material, thickness, width, element, clip=True):
        sign = material.split("\r")[0]
        return group(
            "Butt",
            string("Mat", material),
            number("Thick", thickness),
            number("Width", width),
            integer("Elem", element),
            string("Sign", sign),
            number("Overhung", 0),
            number("Allowance", 0),
            boolean("Clip", clip),
        )

    def cut_type0(self, groove):
        return group(
            "Cut",
            string("Name", groove["sign"]),
            string("Sign", groove["sign"]),
            integer("Type", 0),
            integer("Elem", 4294967295),
            number("Thickness", 0),
            blob("Contour", groove["contour"]),
            blob("Trajectory", groove["trajBlob"]),
            Node("Front", tag=1),  # Базис: пустой узел, тег 1=front
            blob("Transform", IDENTITY),
        )

    def cut_type2(self, label, source, operation, t, *, thick_sign=None, front_tag=1):
        depth = float(operation["depth"])
        if thick_sign is not None:
            thick = thick_sign * depth
        elif abs(float(operation.get("entryZ", 0.0))) < 1e-6:
            thick = depth
        else:
            thick = -depth
        return group(
            "Cut",
            string("Name", label),
            string("Sign", source),
            integer("Type", 2),
            integer("Elem", 4294967295),
            number("Thickness", thick),
            blob("Contour", encode_contour(pocket_contour(operation))),
            blob("Trajectory", struct.pack("<I", 0)),
            Node("Front", tag=front_tag),  # Базис: пустой узел, тег 1|2
            blob("Transform", IDENTITY),
        )

    def add_hardware(self, part_name, drills, *, position=None, technical=False):
        """drills: [{'entry':(x,y,z),'direction':(dx,dy,dz),'diameter':d,'depth':d,'through':bool}] — СК ПАНЕЛИ."""
        fastid = 1000000 + self.nextid
        oid = self.nextid
        self.nextid += 1
        holes = []
        lo = [float("inf")] * 3
        hi = [float("-inf")] * 3
        for h in drills:
            a = list(map(float, h["entry"]))
            v = list(map(float, h["direction"]))
            l = math.sqrt(sum(c * c for c in v))
            v = [c / l for c in v]
            r = float(h["diameter"]) / 2
            depth = float(h["depth"])
            end = [a[i] + v[i] * depth for i in range(3)]
            mode = 1 if h.get("through") else 2
            holes.append(group(
                "Hole",
                *[number(k, val) for k, val in zip(("X", "Y", "Z", "DirX", "DirY", "DirZ", "Radius", "Depth"),
                                                   a + v + [r, depth])],
                integer("DrillMode", mode),
            ))
            for pt in (a, end):
                for i in range(3):
                    for sgn in (-1, 1):
                        e = pt[i] + sgn * r * math.sqrt(max(0.0, 1.0 - v[i] * v[i]))
                        lo[i] = min(lo[i], e)
                        hi[i] = max(hi[i], e)
        self.definitions.append(group(
            "F" + str(fastid),
            string("Name", part_name),
            integer("FastID", fastid),
            integer("DatumMode", 1),
            number("ParamOffset", 0),
            *[number(k, val) for k, val in zip(("MinX", "MinY", "MinZ", "MaxX", "MaxY", "MaxZ"), lo + hi)],
            group("Holes", *holes),
            integer("RotHoleIndex", 4294967295),
            integer("RotEdgeIndex", 4294967295),
        ))
        children = [
            integer("Type", 3001),
            string("Name", part_name),
            integer("ID", oid),
            integer("FastID", fastid),
            integer("SalonType", 0),
        ]
        if position is not None:
            children.append(transform(position))
        children.append(properties({}))
        if technical:
            children.append(integer("BazisFlags", 158))
        return group("Obj", *children)

    def build(self, width, height, depth):
        limits = limits_node(width, height, depth)
        article = group(
            "Article",
            string("Name", self.model_name),
            integer("ID", 0),
            group("Params"),
            number("LDistance", 0),
            number("LDistance.Min", 0),
            number("LDistance.Max", 0),
            boolean("Furniture", False),
            integer("FileType", 1),
            group("ExtraInfo"),
            group("RotationList"),
        )
        doc = group(
            "Document",
            integer("VersionMajor", 25),
            integer("VersionMinor", 17),
            blob("Estimate", b"<Estimate><Order><OrderName/><CreatorName/><OrderCount>1</OrderCount></Order><Materials></Materials></Estimate>"),
            group("FurnList", *self.definitions),
            group("Model", limits, *self.assemblies),
            group("ModelParams", string("Name", self.model_name)),
        )
        header = group("Header", integer("Version", 17), article)
        return ModelFile(header, doc)

    def write(self, path, width, height, depth):
        return self.build(width, height, depth).write(path)
