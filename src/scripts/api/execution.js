// api/execution.js — namespace `execution`: управление выполнением скрипта.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `execution.CancelExecution()` — 4 вызова («СhangeTrajectoryBodyMaterial20.js»:
//     17, 23, 47, 61) — «прервать выполнение скрипта и отменить несохранённые
//     изменения» (bazis-api.d.ts:11275);
//   * `execution.FinishExecution()` — «прервать выполнение и сохранить изменения»;
//   * `execution.ContinueExecution()` — «продолжить выполнение после основного
//     тела скрипта» (пример «Обработка событий в окне модели.js»:17);
//   * `execution.Finish()` — завершение основного тела (TSize3DResizer20.js:22);
//   * `MinimizeApp`/`RestoreApp`/`QuitApp` — управление окном приложения.
//
// Отличие от Базиса: движок СИНХРОННЫЙ, «отменить несохранённые изменения» ⇒
// откатить дерево модели к снимку ДО прогона (тот же механизм, что при откате
// после выбора ребра). Откат делает хост (`onModelRestored`): движок отдаёт ему
// восстановленное дерево, вьювер пересобирает сцену.
//
// Прерывание выполняется МЯГКО: наружу бросается `ExecutionStopped` — runtime
// перехватывает его и превращает прогон в «отменено/завершено», а НЕ в ошибку.

/**
 * Исключение мягкого прерывания скрипта.
 *
 * Имя ошибки — РАЗНОЕ для отмены и завершения: движок различает их по имени
 * (свойства ошибки при пересечении границы realm теряются — их нормализует
 * sandbox.js), поэтому отмена и завершение дают разные `name`.
 */
export class ExecutionStopped extends Error {
  constructor(reason, message) {
    super(message || `выполнение прервано (${reason})`);
    this.name = reason === 'cancel' ? 'ExecutionCancelled' : 'ExecutionFinished';
    this.reason = reason;        // 'cancel' | 'finish'
  }
}

/**
 * @param {object} opts
 *   host — { log(text), warn(text) }
 *   onCancel — откат несохранённых изменений (обычно откат модели)
 *   onFinish — завершение с сохранением изменений
 */
export function createExecutionApi(opts = {}) {
  const host = opts.host || { log() {}, warn() {} };
  const onCancel = typeof opts.onCancel === 'function' ? opts.onCancel : () => {};
  const onFinish = typeof opts.onFinish === 'function' ? opts.onFinish : () => {};

  return {
    /**
     * Прервать выполнение скрипта и отменить несохранённые изменения.
     * В Базисе скрипт после этого не продолжается ⇒ и здесь выполнение
     * прерывается (мягким исключением), а изменения откатываются.
     */
    CancelExecution() {
      host.log('execution.CancelExecution — выполнение прервано, изменения отменены');
      onCancel();
      throw new ExecutionStopped('cancel', 'execution.CancelExecution — выполнение прервано');
    },

    /** Прервать выполнение скрипта и сохранить несохранённые изменения. */
    FinishExecution() {
      host.log('execution.FinishExecution — выполнение завершено, изменения сохранены');
      onFinish();
      throw new ExecutionStopped('finish', 'execution.FinishExecution — выполнение завершено');
    },

    /**
     * Продолжить выполнение скрипта после основного тела.
     * В Базисе это оставляет скрипт «живым» (обработчики событий продолжают
     * работать). Движок синхронный ⇒ просто продолжаем выполнение.
     */
    ContinueExecution() {
      host.log('execution.ContinueExecution — выполнение продолжается');
      return undefined;
    },

    /** Завершить основное тело скрипта (изменения сохраняются). */
    Finish() {
      host.log('execution.Finish — выполнение завершено, изменения сохранены');
      onFinish();
      throw new ExecutionStopped('finish', 'execution.Finish — выполнение завершено');
    },

    /** Свернуть окно приложения (вьювер — окно браузера, не сворачиваем). */
    MinimizeApp() {
      host.log('execution.MinimizeApp — окно приложения не сворачивается');
      return undefined;
    },

    /** Восстановить окно приложения. */
    RestoreApp() {
      host.log('execution.RestoreApp — окно приложения уже восстановлено');
      return undefined;
    },

    /**
     * Завершить работу приложения. Вьювер — вкладка браузера: закрывать её
     * нельзя (иначе потеряется несохранённая модель) ⇒ только запись в журнал.
     */
    QuitApp() {
      host.warn('execution.QuitApp — закрыть приложение из скрипта нельзя');
      return undefined;
    },
  };
}
