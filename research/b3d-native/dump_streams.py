"""Дамп несжатых потоков header/document диаг-файла (для байт-сверки с JS-портом)."""
import sys, pathlib, hashlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from bz85w import ModelFile, encode_stream, CHECKSUM_SUFFIX

mf = ModelFile.read(sys.argv[1])
h = encode_stream(mf.header)
d = encode_stream(mf.document)
out = pathlib.Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
(out / 'header.bin').write_bytes(h)
(out / 'document.bin').write_bytes(d)
print('header', len(h), hashlib.sha256(h).hexdigest()[:16])
print('document', len(d), hashlib.sha256(d).hexdigest()[:16])
