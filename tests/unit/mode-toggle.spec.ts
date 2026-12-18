// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearToggleNotice, createModeToggle, setToggleBusy, showToggleNotice } from '../../src/mode-toggle';

describe('createModeToggle', () => {
    it('keeps the DOM contract the content script and CSS rely on (AC8)', () => {
        const el = createModeToggle('right', 'wiki');
        expect(el.id).toBe('wysiwyg-toggle-container');
        expect(el.getAttribute('data-position')).toBe('right');
        expect(el.hasAttribute('data-context')).toBe(false);
        expect(el.querySelector('input#wysiwyg-toggle-input[type=checkbox]')).not.toBeNull();
        expect(el.querySelector('.toggle-label.markdown-label.active')).not.toBeNull();
        expect(el.querySelector('.toggle-label.wysiwyg-label')).not.toBeNull();
        expect(el.querySelector('.toggle-slider')).not.toBeNull();
    });

    it('marks the Files variant for CSS', () => {
        const el = createModeToggle('left', 'repo-file');
        expect(el.getAttribute('data-context')).toBe('repo-file');
        expect(el.getAttribute('data-position')).toBe('left');
    });

    it('is an accessible switch group (UX §9)', () => {
        const el = createModeToggle('right', 'repo-file');
        const group = el.querySelector('[role=group]')!;
        expect(group.getAttribute('aria-label')).toBe('Editor mode');
        const input = el.querySelector('#wysiwyg-toggle-input')!;
        expect(input.getAttribute('role')).toBe('switch');
        const labelledBy = input.getAttribute('aria-labelledby')!;
        expect(el.querySelector(`#${labelledBy}`)!.textContent!.trim()).toBe('WYSIWYG');
    });

    it('only the switch is interactive: the mode names are inert text, not labels for the input', () => {
        const el = createModeToggle('right', 'wiki');
        expect(el.querySelector('label.toggle-label')).toBeNull();
        expect(el.querySelector('label[for="wysiwyg-toggle-input"]')).toBeNull();
        expect(el.querySelector('label.toggle-switch input#wysiwyg-toggle-input')).not.toBeNull();
        const input = el.querySelector('#wysiwyg-toggle-input') as HTMLInputElement;
        el.querySelector<HTMLElement>('.toggle-label.wysiwyg-label')!.click();
        el.querySelector<HTMLElement>('.toggle-label.markdown-label')!.click();
        expect(input.checked).toBe(false);
    });

    it('starts unchecked and enabled', () => {
        const el = createModeToggle('right', 'repo-file');
        const input = el.querySelector('#wysiwyg-toggle-input') as HTMLInputElement;
        expect(input.checked).toBe(false);
        expect(input.disabled).toBe(false);
    });
});

describe('toggle notice slot (S6 / image-paste, role=status)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('exists empty, as a polite status region in the same row as the switch', () => {
        const el = createModeToggle('right', 'repo-file');
        const slot = el.querySelector('#wysiwyg-notice')!;
        expect(slot.getAttribute('role')).toBe('status');
        expect(slot.textContent).toBe('');
        expect(el.querySelector('.wysiwyg-toggle')!.parentElement).toBe(el);
        expect(slot.parentElement).toBe(el);
    });

    it('shows the message and clears it after the ttl', () => {
        const el = createModeToggle('right', 'repo-file');
        showToggleNotice(el, 'hello', 8000);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('hello');
        vi.advanceTimersByTime(7999);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('hello');
        vi.advanceTimersByTime(1);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('');
    });

    it('a newer notice replaces the older one and is not cut short by the older timer', () => {
        const el = createModeToggle('right', 'repo-file');
        showToggleNotice(el, 'first', 6000);
        vi.advanceTimersByTime(4000);
        showToggleNotice(el, 'second', 6000);
        vi.advanceTimersByTime(3000);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('second');
        vi.advanceTimersByTime(3000);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('');
    });

    it('clearToggleNotice empties it immediately and cancels the timer', () => {
        const el = createModeToggle('right', 'repo-file');
        showToggleNotice(el, 'x', 6000);
        clearToggleNotice(el);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('');
        showToggleNotice(el, 'y', 6000);
        vi.advanceTimersByTime(1000);
        expect(el.querySelector('#wysiwyg-notice')!.textContent).toBe('y');
    });
});

describe('setToggleBusy (loading state)', () => {
    it('disables the switch while loading and restores it', () => {
        const el = createModeToggle('right', 'repo-file');
        const input = el.querySelector('#wysiwyg-toggle-input') as HTMLInputElement;
        setToggleBusy(el, true);
        expect(input.disabled).toBe(true);
        expect(input.getAttribute('aria-disabled')).toBe('true');
        setToggleBusy(el, false);
        expect(input.disabled).toBe(false);
        expect(input.getAttribute('aria-disabled')).not.toBe('true');
    });
});
