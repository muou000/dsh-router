'use strict';

// Catalogs and streams can ignore cancellation. Observe late rejections even
// after releasing the caller, and don't start work after an intervening abort.
function bounded(signal, run) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => { signal.throwIfAborted(); return run(); }).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

// Cleanup must not replace a terminal frame, delay failover or hold an abort.
function closeStream(iterator) {
  void Promise.resolve().then(() => iterator?.return?.()).catch(() => {});
}

module.exports = { bounded, closeStream };
