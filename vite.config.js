import { defineConfig } from 'vite';
import path from 'node:path';
import fs from 'node:fs';

// Папка боевых проектов БАЗИС (выгрузки .model.xml рядом с .b3d).
// Открывается из приложения по ссылке ?sample=<файл> через /@fs/ — файлы не копируются в репозиторий.
const PROJECTS_DIR = 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';

// Текстуры материалов лежат на диске Базиса (десятки МБ) — раздаём их
// dev-сервером по адресу /tex/<закодированный абсолютный путь>, без копирования
// в public/. Карта public/materials-tex.json хранит абсолютные пути.
const TEX_ROOTS = [
  'E:\\Работа\\YandexDisk\\Bazis8\\Текстура',
  'E:\\Работа\\YandexDisk\\Bazis8\\Кабанизм\\#_Текстуры Материалов',
];
const DOCKER_TEX_MAP = [
  ['e:/работа/yandexdisk/bazis8/текстура', '/tex-roots/Текстура'],
  ['e:/работа/yandexdisk/bazis8/кабанизм/#_текстуры материалов', '/tex-roots/Кабанизм'],
];

/** Плагин: /tex/<encodeURIComponent(путь)> → файл с диска (только из корней текстур). */
const DRAW_LAYOUT_FILE = path.resolve(import.meta.dirname, 'draw-layout.json');

/** Настройки чертежей сохраняются отдельным локальным JSON-файлом проекта. */
function drawLayoutServer() {
  const middleware = (req, res, next) => {
    if (req.method === 'GET') {
      if (!fs.existsSync(DRAW_LAYOUT_FILE)) { res.statusCode = 404; res.end('{"error":"not-found"}'); return; }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      // Редактор сравнивает mtime файла с временем локального сохранения:
      // старый файл не должен затирать более свежие правки из localStorage.
      const mtime = fs.statSync(DRAW_LAYOUT_FILE).mtime;
      res.setHeader('Last-Modified', mtime.toUTCString());
      // HTTP-дата округлена до секунды; точное время нужно для сравнения с
      // localStorage, иначе правки в пределах одной секунды считаются старее.
      res.setHeader('X-Layout-Mtime', String(mtime.getTime()));
      fs.createReadStream(DRAW_LAYOUT_FILE).pipe(res);
      return;
    }
    if (req.method !== 'POST') { res.statusCode = 405; res.end('{"error":"method-not-allowed"}'); return; }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1_000_000) { res.statusCode = 413; res.end('{"error":"too-large"}'); req.destroy(); }
    });
    req.on('end', () => {
      try {
        const value = JSON.parse(body);
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('expected object');
        fs.writeFileSync(DRAW_LAYOUT_FILE, JSON.stringify(value, null, 2) + '\n', 'utf8');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end('{"ok":true}');
      } catch (error) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: error.message }));
      }
    });
  };
  return {
    name: 'draw-layout-server',
    configureServer(server) { server.middlewares.use('/api/draw-layout', middleware); },
    // Собранная версия (vite preview) тоже сохраняет формат, а не отдаёт SPA.
    configurePreviewServer(server) { server.middlewares.use('/api/draw-layout', middleware); }
  };
}

function resolveTexPath(rawUrl) {
  const rel = decodeURIComponent((rawUrl || '').replace(/^\/+/, ''));
  const unixRel = rel.replace(/\\/g, '/');
  const low = unixRel.toLowerCase();
  if (process.platform !== 'win32') {
    for (const [winPrefix, linuxPrefix] of DOCKER_TEX_MAP) {
      if (low.startsWith(winPrefix)) {
        const mapped = path.posix.join(linuxPrefix, unixRel.slice(winPrefix.length));
        if (fs.existsSync(mapped) && fs.statSync(mapped).isFile()) return mapped;
      }
    }
  }
  const abs = path.normalize(rel).replace(/^([A-Za-z]):/, (m, d) => d.toUpperCase() + ':');
  const ok = TEX_ROOTS.some((root) => abs.toLowerCase().startsWith(path.normalize(root).toLowerCase()));
  if (!ok || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return abs;
}

function texServer() {
  const middleware = (req, res, next) => {
    const abs = resolveTexPath(req.url);
    if (!abs) return next();
    const ext = path.extname(abs).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg');
    res.setHeader('Content-Type', mime);
    // 304 по If-Modified-Since: нет — перевозится в HTTP (клиентский кэш
    // текстур в src/store/tex-cache.js ходит в сеть один раз на файл)
    const mtime = fs.statSync(abs).mtime;
    res.setHeader('Last-Modified', mtime.toUTCString());
    const ims = req.headers['if-modified-since'];
    // HTTP-дата — с точностью до секунды: миллисекунды mtime отбрасываем
    if (ims && Math.floor(mtime.getTime() / 1000) === Math.floor(new Date(ims).getTime() / 1000)) {
      res.statusCode = 304;
      res.end();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(abs).pipe(res);
  };
  return {
    name: 'bazis-tex-server',
    configureServer(server) {
      server.middlewares.use('/tex', middleware);
    },
    // Собранная версия (vite preview) тоже отдаёт текстуры: иначе /tex уходит
    // в SPA-fallback, TextureLoader получает index.html вместо картинки, и
    // материал панели рисуется чёрным (в отличие от dev-сервера).
    configurePreviewServer(server) {
      server.middlewares.use('/tex', middleware);
    },
  };
}

export default defineConfig({
  plugins: [texServer(), drawLayoutServer() ],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        // визуальный редактор компоновки чертежей — отдельная страница
        drawEditor: 'draw-editor.html',
        // витрина дизайн-системы и инспектор иконок
        design: 'design.html'
      }
    }
  },
  server: {
    watch: {
      // Docker Desktop на Windows использует polling для bind mounts. Не сканируем
      // каталоги, не участвующие в работе dev-сервера: иначе каждый обход
      // обращается к медленной 9p-ФС, хотя HMR нужны только src/public и страницы.
      ignored: ['**/dev/**', '**/docs/**', '**/tools/**', '**/tmp/**', '**/scratch/**', '**/dist/**', '**/.git/**', '**/node_modules/**']
    },
    fs: {
      // отдаём наружу только рабочую папку проектов (и сам проект)
      allow: [path.resolve(import.meta.dirname), PROJECTS_DIR]
    }
  },
  optimizeDeps: {
    exclude: ['@classcad/smlibwasm', 'replicad-opencascadejs']
  },
  worker: {
    // ponytail: smlibwasm kernel.js имеет top-level await → iife падает
    format: 'es'
  }
});
