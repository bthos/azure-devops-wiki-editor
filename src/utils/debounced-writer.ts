export interface DebouncedWriter {
    /** Arms the window if idle; calls during an armed window are absorbed (it is not extended). */
    schedule(): void;
    /** Runs the pending write now, synchronously. No-op when nothing is scheduled. */
    flush(): void;
    /** Drops the pending write. */
    cancel(): void;
    readonly pending: boolean;
}

/**
 * Trailing write with a fixed, non-resetting window: a steady stream of `schedule()` calls still
 * writes every `ms`, so the target never lags more than one window behind (no starvation).
 * Nothing is written unless `schedule()` was called, which is what keeps merely opening and
 * closing the WYSIWYG view from dirtying the file.
 */
export function createDebouncedWriter(write: () => void, ms = 150): DebouncedWriter {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clear = (): boolean => {
        if (timer === null) return false;
        clearTimeout(timer);
        timer = null;
        return true;
    };

    return {
        schedule() {
            if (timer !== null) return;
            timer = setTimeout(() => {
                timer = null;
                write();
            }, ms);
        },
        flush() {
            if (clear()) write();
        },
        cancel() {
            clear();
        },
        get pending() {
            return timer !== null;
        },
    };
}
