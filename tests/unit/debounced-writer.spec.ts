import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebouncedWriter } from '../../src/utils/debounced-writer';

describe('createDebouncedWriter (UX §4 sync contract)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('coalesces bursts into one write and never delays past the window (no starvation)', () => {
        const write = vi.fn();
        const w = createDebouncedWriter(write, 150);
        w.schedule();
        vi.advanceTimersByTime(100);
        w.schedule();
        vi.advanceTimersByTime(49);
        expect(write).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(write).toHaveBeenCalledTimes(1);
    });

    it('flush writes synchronously once and cancels the timer', () => {
        const write = vi.fn();
        const w = createDebouncedWriter(write, 150);
        w.schedule();
        expect(w.pending).toBe(true);
        w.flush();
        expect(write).toHaveBeenCalledTimes(1);
        expect(w.pending).toBe(false);
        vi.advanceTimersByTime(1000);
        expect(write).toHaveBeenCalledTimes(1);
    });

    it('flush with nothing scheduled does not write (AC9: viewing must not dirty the file)', () => {
        const write = vi.fn();
        const w = createDebouncedWriter(write, 150);
        w.flush();
        vi.advanceTimersByTime(1000);
        expect(write).not.toHaveBeenCalled();
    });

    it('cancel drops the pending write', () => {
        const write = vi.fn();
        const w = createDebouncedWriter(write, 150);
        w.schedule();
        w.cancel();
        vi.advanceTimersByTime(1000);
        expect(write).not.toHaveBeenCalled();
        expect(w.pending).toBe(false);
    });

    it('can be scheduled again after a write', () => {
        const write = vi.fn();
        const w = createDebouncedWriter(write, 150);
        w.schedule();
        vi.advanceTimersByTime(150);
        w.schedule();
        vi.advanceTimersByTime(150);
        expect(write).toHaveBeenCalledTimes(2);
    });

    it('defaults to a 150 ms window', () => {
        const write = vi.fn();
        const w = createDebouncedWriter(write);
        w.schedule();
        vi.advanceTimersByTime(149);
        expect(write).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(write).toHaveBeenCalledTimes(1);
    });
});
