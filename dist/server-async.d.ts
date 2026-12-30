/** Serializes async tasks in strict FIFO order so overlapping operations never race. */
export declare class SerialQueue {
    #private;
    run<T>(task: () => Promise<T>): Promise<T>;
}
/** Serializes async tasks per string key while cleaning up idle queue entries. */
export declare class KeyedQueue {
    #private;
    enqueue<T>(key: string, task: () => Promise<T>): Promise<T>;
}
