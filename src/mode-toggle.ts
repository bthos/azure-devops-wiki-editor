/**
 * The Markdown ⇄ WYSIWYG switch shown above the editor: the wiki editor (inside `.wiki-editor`) and
 * Repos → Files (first child of `.page-content`). One component for both; only Files carries
 * `data-context="repo-file"` (floating-row styling in `public/custom-styles.css`).
 *
 * DOM contract relied on by `main.ts` and the CSS: `#wysiwyg-toggle-container[data-position]` >
 * `.wysiwyg-toggle` (`.toggle-label.markdown-label`, `.toggle-switch > input#wysiwyg-toggle-input +
 * .toggle-slider`, `.toggle-label.wysiwyg-label`) and `#wysiwyg-notice` in the same row.
 */

import type { PageContext } from './utils/page-context';

const INPUT_ID = 'wysiwyg-toggle-input';
const WYSIWYG_LABEL_ID = 'wysiwyg-toggle-label';
const NOTICE_ID = 'wysiwyg-notice';

export type ToggleNoticeKind = 'info' | 'error';

const noticeTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

function noticeSlot(toggle: HTMLElement): HTMLElement | null {
    return toggle.querySelector<HTMLElement>(`#${NOTICE_ID}`);
}

function cancelNoticeTimer(toggle: HTMLElement): void {
    const timer = noticeTimers.get(toggle);
    if (timer === undefined) return;
    clearTimeout(timer);
    noticeTimers.delete(toggle);
}

function emptyNotice(slot: HTMLElement): void {
    slot.textContent = '';
    slot.removeAttribute('data-kind');
}

/**
 * Builds the switch. The WYSIWYG label is a real `<label for>` and names the `role="switch"` input;
 * the Markdown label stays inert (flipping the checkbox from it would turn WYSIWYG *on*).
 */
export function createModeToggle(position: string, context: PageContext): HTMLElement {
    const container = document.createElement('div');
    container.id = 'wysiwyg-toggle-container';
    container.setAttribute('data-position', position);
    if (context === 'repo-file') {
        container.setAttribute('data-context', context);
    }
    container.innerHTML = `
        <div class="wysiwyg-toggle" role="group" aria-label="Editor mode">
            <span class="toggle-label markdown-label active">Markdown</span>
            <label class="toggle-switch">
                <input type="checkbox" id="${INPUT_ID}" role="switch" aria-labelledby="${WYSIWYG_LABEL_ID}">
                <span class="toggle-slider"></span>
            </label>
            <label class="toggle-label wysiwyg-label" id="${WYSIWYG_LABEL_ID}" for="${INPUT_ID}">WYSIWYG</label>
        </div>
        <div id="${NOTICE_ID}" role="status"></div>
    `;
    return container;
}

/** Reflects the mode on the switch and swaps the active label (programmatic; fires no `change`). */
export function setToggleMode(toggle: HTMLElement, isWysiwyg: boolean): void {
    const input = toggle.querySelector<HTMLInputElement>(`#${INPUT_ID}`);
    if (input) input.checked = isWysiwyg;
    toggle.querySelector('.toggle-label.markdown-label')?.classList.toggle('active', !isWysiwyg);
    toggle.querySelector('.toggle-label.wysiwyg-label')?.classList.toggle('active', isWysiwyg);
}

/**
 * Shows `message` in the toggle's status region for `ttlMs`. A newer notice replaces the older one
 * and owns the timer; `kind: 'error'` is only a styling hook (`data-kind`).
 */
export function showToggleNotice(
    toggle: HTMLElement,
    message: string,
    ttlMs: number,
    kind: ToggleNoticeKind = 'info',
): void {
    const slot = noticeSlot(toggle);
    if (!slot) return;
    cancelNoticeTimer(toggle);
    slot.textContent = message;
    if (kind === 'error') {
        slot.setAttribute('data-kind', 'error');
    } else {
        slot.removeAttribute('data-kind');
    }
    noticeTimers.set(
        toggle,
        setTimeout(() => {
            noticeTimers.delete(toggle);
            emptyNotice(slot);
        }, ttlMs),
    );
}

export function clearToggleNotice(toggle: HTMLElement): void {
    cancelNoticeTimer(toggle);
    const slot = noticeSlot(toggle);
    if (slot) emptyNotice(slot);
}

/** Disables the switch while the WYSIWYG editor loads (`aria-disabled` mirrors it for assistive tech). */
export function setToggleBusy(toggle: HTMLElement, busy: boolean): void {
    const input = toggle.querySelector<HTMLInputElement>(`#${INPUT_ID}`);
    if (!input) return;
    input.disabled = busy;
    if (busy) {
        input.setAttribute('aria-disabled', 'true');
    } else {
        input.removeAttribute('aria-disabled');
    }
}
