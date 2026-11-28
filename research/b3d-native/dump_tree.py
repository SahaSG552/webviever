"""Текстовый дамп дерева потока (для diff двух реализаций)."""
import sys
sys.path.insert(0, r"C:\Users\User\AppData\Local\Temp\ib-writer")
from bz85w import Reader
import zlib, struct

TAGS = {0: 'G', 3: 'B', 4: 'I', 5: 'N', 6: 'S', 7: 'X', 8: 'E'}

def dump(data):
    r = Reader(data)
    keys = r.dictionary()
    out = []
    def rec(depth):
        ki = r.u32(); nchild = r.u32(); tag = r.take(1)[0]
        key = None if ki == 0xFFFFFFFF else keys[ki]
        v = ''
        if tag == 3: v = repr(r.take(1)[0])
        elif tag == 4: v = repr(struct.unpack('<I', r.take(4))[0])
        elif tag in (5, 9): v = repr(struct.unpack('<d', r.take(8))[0])
        elif tag == 6:
            ln = r.u32(); v = repr(r.take(ln * 2).decode('utf-16le'))
        elif tag == 7:
            ln = r.u32(); v = f'blob[{ln}]=' + r.take(ln)[:16].hex()
        elif tag == 8: v = '""'
        out.append('  ' * depth + f'{key}:{TAGS.get(tag, tag)}={v}')
        for _ in range(nchild):
            rec(depth + 1)
    rec(0)
    return '\n'.join(out)

src = sys.argv[1]
data = zlib.decompress(open(src, 'rb').read()) if len(sys.argv) > 2 else open(src, 'rb').read()
print(dump(data))
