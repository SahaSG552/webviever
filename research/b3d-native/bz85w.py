"""Чистая реконструкция bz85.py (InsightBazis) — только запись/чтение контейнера.

Реконструировано из pydisasm(bz85.pyc), python 3.12, xdis 6.3.0.
Формат:
  MAGIC = b'BZ85\x01\x00\x00\xff\x00'
  header-поток (НЕ сжат) + BODY_MARKER + zlib(document) + trailer(64) =
  sha512(prefix + CHECKSUM_SUFFIX), CHECKSUM_SUFFIX = bytes.fromhex('8dba5708cc5e4dfe')

Поток = словарь + узлы.
  словарь: U32(count) + [U32(len)+ascii]  (keys=None → sorted({''} ∪ keys))
  узел:    U32(keyIdx | 0xFFFFFFFF) + U32(len(children)) + u8(tag) + body
    tag 0/1/2/8 → пусто; 3 → 1 байт; 4 → U32; 5/9 → '<d' (8 байт);
    6 → U32(len*2?) + utf-16le; 7 → U32(len) + blob
"""
from __future__ import annotations
import hashlib
import struct
import zlib
from dataclasses import dataclass, field

MAGIC = b"BZ85\x01\x00\x00\xff\x00"
BODY_MARKER = b"\x01\x00\x00\xff\x01"
CHECKSUM_SUFFIX = bytes.fromhex("8dba5708cc5e4dfe")

# tag values
GROUP = 0
STRING = 6
INTEGER = 4
NUMBER = 5
BOOL = 3
BLOB = 7
# tag 8 — ? (пустой, встречается как пустой контейнер), 9 — второй числовой тип


def U32(v: int) -> bytes:
    return struct.pack("<I", v & 0xFFFFFFFF)


@dataclass
class Node:
    key: str
    tag: int = GROUP
    value: object = None
    children: list = field(default_factory=list)

    def child(self, key: str) -> "Node":
        for c in self.children:
            if c.key == key:
                return c
        raise KeyError(key)

    def get(self, key: str, default=None):
        try:
            return self.child(key).value
        except KeyError:
            return default

    def __repr__(self):
        if self.children:
            return f"{self.key}({self.tag})[{', '.join(map(repr, self.children))}]"
        return f"{self.key}({self.tag})={self.value!r}"


# ---- конструкторы (writer.py) ----

def group(key, *children):
    return Node(key, GROUP, None, list(children))


def string(key, value):
    return Node(key, STRING, str(value))


def integer(key, value):
    return Node(key, INTEGER, int(value))


def number(key, value):
    return Node(key, NUMBER, float(value))


def boolean(key, value):
    return Node(key, BOOL, 1 if value else 0)


def blob(key, value):
    return Node(key, BLOB, bytes(value))


def walk(n: Node):
    yield n
    for c in n.children:
        yield from walk(c)


def encode_stream(root: Node, keys=None) -> bytes:
    if keys is None:
        names = {""}
        for n in walk(root):
            if n.key:
                names.add(n.key)
        keys = sorted(names)
    indices = {k: i for i, k in enumerate(keys)}
    dictionary = U32(len(keys)) + b"".join(
        U32(len(k.encode("ascii"))) + k.encode("ascii") for k in keys
    )

    def encode(n: Node) -> bytes:
        b = U32(0xFFFFFFFF if n.key is None else indices[n.key])
        b += U32(len(n.children))
        b += bytes([n.tag])
        if n.tag in (0, 1, 2, 8):
            pass
        elif n.tag == 3:
            b += bytes([n.value])
        elif n.tag == 4:
            b += U32(n.value)
        elif n.tag in (5, 9):
            b += struct.pack("<d", n.value)
        elif n.tag == 6:
            raw = n.value.encode("utf-16le")
            b += U32(len(raw) // 2) + raw
        elif n.tag == 7:
            b += U32(len(n.value)) + n.value
        else:
            raise ValueError("Unsupported tag " + str(n.tag))
        b += b"".join(encode(c) for c in n.children)
        return b

    return dictionary + encode(root)


# ---- чтение (для сверки) ----

class Reader:
    def __init__(self, data: bytes):
        self.d = data
        self.p = 0

    def take(self, n: int) -> bytes:
        b = self.d[self.p : self.p + n]
        self.p += n
        return b

    def u32(self) -> int:
        return struct.unpack("<I", self.take(4))[0]

    def dictionary(self):
        count = self.u32()
        keys = []
        for _ in range(count):
            ln = self.u32()
            keys.append(self.take(ln).decode("ascii"))
        return keys

    def node(self, keys):
        ki = self.u32()
        nchild = self.u32()
        tag = self.take(1)[0]
        key = None if ki == 0xFFFFFFFF else keys[ki]
        if tag in (0, 1, 2, 8):
            value = None
        elif tag == 3:
            value = self.take(1)[0]
        elif tag == 4:
            value = self.u32()
        elif tag in (5, 9):
            value = struct.unpack("<d", self.take(8))[0]
        elif tag == 6:
            ln = self.u32()
            value = self.take(ln * 2).decode("utf-16le")
        elif tag == 7:
            ln = self.u32()
            value = self.take(ln)
        else:
            raise ValueError("Unsupported tag " + str(tag))
        children = [self.node(keys) for _ in range(nchild)]
        return Node(key, tag, value, children)


@dataclass
class ModelFile:
    header: Node
    document: Node
    trailer: bytes = b""
    header_keys: list | None = None
    document_keys: list | None = None
    original_document: bytes | None = None
    original_header: bytes | None = None

    def write(self, path) -> str:
        h = encode_stream(self.header, self.header_keys if self.header_keys else None)
        d = encode_stream(self.document, self.document_keys if self.document_keys else None)
        data = MAGIC + h + BODY_MARKER + zlib.compress(d)
        data += hashlib.sha512(data + CHECKSUM_SUFFIX).digest()
        import pathlib
        path = pathlib.Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return str(path)

    @staticmethod
    def read(path) -> "ModelFile":
        import pathlib
        raw = pathlib.Path(path).read_bytes()
        assert raw.startswith(MAGIC), "not BZ85"
        p = raw.index(BODY_MARKER, len(MAGIC))
        header_raw = raw[len(MAGIC):p]
        body = raw[p + len(BODY_MARKER):-64]
        trailer = raw[-64:]
        calc = hashlib.sha512(raw[:-64] + CHECKSUM_SUFFIX).digest()
        assert trailer == calc, "checksum mismatch"
        doc = zlib.decompress(body)
        hr = Reader(header_raw)
        hk = hr.dictionary()
        header = hr.node(hk)
        assert hr.p == len(header_raw)
        dr = Reader(doc)
        dk = dr.dictionary()
        document = dr.node(dk)
        assert dr.p == len(doc)
        return ModelFile(header, document, trailer, hk, dk, doc, header_raw)


if __name__ == "__main__":
    import sys
    mf = ModelFile.read(sys.argv[1])
    print("HEADER:", mf.header)
    def brief(n, depth=0, maxdepth=3):
        pad = "  " * depth
        if n.tag == GROUP:
            print(f"{pad}{n.key}[{len(n.children)}]")
            if depth < maxdepth:
                for c in n.children:
                    brief(c, depth + 1, maxdepth)
        else:
            v = n.value
            if isinstance(v, bytes) and len(v) > 24:
                v = f"<blob {len(v)}b>"
            print(f"{pad}{n.key} = {v!r}")
    brief(mf.document, maxdepth=int(sys.argv[2]) if len(sys.argv) > 2 else 2)
