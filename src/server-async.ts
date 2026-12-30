/** Serializes async tasks in strict FIFO order so overlapping operations never race. */
export class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#tail.then(task, task);
    this.#tail = next.catch(() => undefined);
    return next;
  }
}

/** Serializes async tasks per string key while cleaning up idle queue entries. */
export class KeyedQueue {
  readonly #queues = new Map<string, Promise<unknown>>();

  enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.#queues.get(key) ?? Promise.resolve();
    const run = previous.then(task, task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.#queues.set(key, tail);
    tail.finally(() => {
      if (this.#queues.get(key) === tail) {
        this.#queues.delete(key);
      }
    });
    return run;
  }
}
