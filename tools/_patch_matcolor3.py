"""model.js: дефолтный цвет материала Базиса (0x7FB6F6) и ширина 0; рамка — «~$$$ModelLimits»."""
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
            print('NOT FOUND in', path, ':', old[:170]); sys.exit(1)
    io.open(path, 'w', encoding='utf-8', newline='').write(s)

patch(r'E:\Работа\Programming\Projects\webviewer\src\scripts\api\model.js', [(
"""      /**
       * `Material` панели — имя, артикул, толщина и ЦВЕТ материала.
       *
       * Цвет лежит в самом файле: у панели есть локальный цвет материала
       * (`panel.matColor`, «7fb6f6») — в Базисе это и есть DiffuseColor
       * (выгрузка пишет matColor=«7fb6f6»). Ширины листа в Базисе тут нет
       * (matWidth=0), поэтому она нулевая.
       */
      get Material() {
        const m = materialParts(p);
        const mc = p.matColor ? parseInt(String(p.matColor), 16) : NaN;
        return {
          Name: m.name,
          Article: m.art,
          Thickness: thicknessOf(node),
          MaterialName: materialNameOf(p),
          DiffuseColor: Number.isFinite(mc) ? mc : undefined,
          Width: 0,
        };
      },""",
"""      /**
       * `Material` панели — имя, артикул, толщина и ЦВЕТ материала.
       *
       * В Базисе цвет материала по умолчанию — 0x7FB6F6 (выгрузка пишет
       * matColor=«7fb6f6»); в самом `.b3d` цвета нет (у панели бывает локальный
       * `panel.matColor` — он важнее). Ширины листа в Базисе тут нет ⇒ 0.
       */
      get Material() {
        const m = materialParts(p);
        const local = p.matColor ? parseInt(String(p.matColor), 16) : NaN;
        return {
          Name: m.name,
          Article: m.art,
          Thickness: thicknessOf(node),
          MaterialName: materialNameOf(p),
          DiffuseColor: Number.isFinite(local) ? local : DEFAULT_MATERIAL_COLOR,
          Width: 0,
        };
      },
      /** Ширина материала в Базисе не заполнена (matWidth=0 в выгрузке). */
      get MaterialWidth() { return 0; },"""),
("""    if (node.type === 'limits' && node.body) {
      return merge(base, {
        get Width() { return num(body.w); },
        get Height() { return num(body.h); },
        get Depth() { return num(body.d); },
        get Thickness() { return num(body.d); },
        get MaterialName() { return str(body.mat); },
        get Material() { return body.mat ? { Name: str(body.mat), Article: '' } : null; },
        get MaterialWidth() { return 0; },
      });
    }""",
"""    if (node.type === 'limits' && node.body) {
      return merge(base, {
        get Width() { return num(body.w); },
        get Height() { return num(body.h); },
        get Depth() { return num(body.d); },
        get Thickness() { return num(body.d); },
        // Габаритная рамка в Базисе — СИНТЕТИЧЕСКИЙ материал «~$$$ModelLimits»
        // зелёного цвета (выгрузка: mat=«~$$$ModelLimits» matColor=«ff00»).
        get MaterialName() { return LIMITS_MATERIAL; },
        get Material() { return { Name: LIMITS_MATERIAL, Article: '', DiffuseColor: LIMITS_MATERIAL_COLOR }; },
        get MaterialWidth() { return 0; },
      });
    }"""),
("""const colorLike = (v) => v === DEFAULT_COLOR""",
"""const colorLike = (v) => v === DEFAULT_COLOR"""),
])
