"""native-doc.js + model.js: тип изделия (ExtraInfo заголовка) → furnType у всех узлов."""
import io, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

def patch(path, pairs):
    s = io.open(path, 'r', encoding='utf-8', newline='').read()
    for i, (old, new) in enumerate(pairs):
        o = old.replace('\n', '\r\n'); n = new.replace('\n', '\r\n')
        if o in s:
            s = s.replace(o, n, 1); print(path, 'pair', i, 'ok')
        elif old in s:
            s = s.replace(old, new, 1); print(path, 'pair', i, 'ok(lf)')
        else:
            print('NOT FOUND in', path, ':', old[:160]); sys.exit(1)
    io.open(path, 'w', encoding='utf-8', newline='').write(s)

patch(r'E:\Работа\Programming\Projects\webviewer\src\b3d\native-doc.js', [
# 1) писать ExtraInfo заголовка (тип изделия) — если он есть в статье
("""    i('FileType', num(art && art.fileType, 1)),
    g('ExtraInfo'),""",
"""    i('FileType', num(art && art.fileType, 1)),
    // «Тип изделия» (ExtraInfo заголовка) — в Базисе он общий для модели, и
    // выгрузка пишет его КАЖДОМУ узлу (furnType=«Корпус верхний»).
    ...(art && art.furnType ? [s('ExtraInfo', String(art.furnType))] : [g('ExtraInfo')]),"""),
# 2) читать ExtraInfo в статью
("""    article: {
      name,
      order,""",
"""    article: {
      name,
      order,
      // тип изделия — из ExtraInfo заголовка (в Базисе общий для модели)
      ...(article && kidv(article, 'ExtraInfo') ? { furnType: String(kidv(article, 'ExtraInfo')) } : {}),"""),
])

patch(r'E:\Работа\Programming\Projects\webviewer\src\scripts\api\model.js', [
("""    /** Тип фурнитуры/изделия (строковое поле «ExtraInfo» записи). */
    get FurnType() { return str(node.furnType); },""",
"""    /**
     * Тип изделия (`FurnType`) — в Базисе он ОБЩИЙ для модели (поле ExtraInfo
     * заголовка), и выгрузка пишет его каждому узлу. Поэтому берём из статьи,
     * а из записи узла — только если он там есть.
     */
    get FurnType() {
      const a = state().article || {};
      return str(node.furnType) || str(a.furnType);
    },"""),
("""    /** ArtPos() { return ''; },""", """    /** ArtPos() { return ''; },"""),
])
