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

/** Плагин: /tex/<encodeURIComponent(путь)> → файл с диска (только из корней текстур). */
function texServer() {
  const middleware = (req, res, next) => {
    let rel = decodeURIComponent((req.url || '').replace(/^\/+/, ''));
    const abs = path.normalize(rel).replace(/^([A-Za-z]):/, (m, d) => d.toUpperCase() + ':');
    const ok = TEX_ROOTS.some((root) => abs.toLowerCase().startsWith(path.normalize(root).toLowerCase()));
    if (!ok || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return next();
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
  plugins: [texServer()],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        // визуальный редактор компоновки чертежей — отдельная страница
        drawEditor: 'draw-editor.html'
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
