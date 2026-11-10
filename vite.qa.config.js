import { defineConfig } from 'vite';
import path from 'node:path';

// Папка боевых проектов БАЗИС — те же /@fs/-доступы, что у основного конфига.
const PROJECTS_DIR = 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';

// QA-конфиг: без HMR и без файлового вотчера.
// Нужен для визуальной проверки 2D-редактора: обычный dev-сервер перезагружает
// страницу при любом изменении в src/, а параллельная правка файлов убивает
// открытый редактор скетча на середине проверки.
export default defineConfig({
  server: {
    hmr: false,
    watch: { ignored: ['**/*'] },
    fs: {
      allow: [path.resolve(import.meta.dirname), PROJECTS_DIR]
    }
  },
  optimizeDeps: {
    exclude: ['@classcad/smlibwasm', 'replicad-opencascadejs']
  },
  worker: {
    format: 'es'
  }
});
