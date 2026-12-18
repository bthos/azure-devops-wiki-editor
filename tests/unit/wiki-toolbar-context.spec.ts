// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { wikiPmToolbarAttachmentButtonHtml, wikiPmToolbarInnerHtml } from '../../src/editor/wiki-pm-toolbar-html';
import { pruneToolbarForContext, REPO_FILE_HIDDEN_TOOLBAR_ACTIONS } from '../../src/editor/wiki-toolbar-context';

function buildToolbar(): HTMLElement {
    const el = document.createElement('div');
    el.innerHTML = wikiPmToolbarInnerHtml({ attachmentButtonHtml: wikiPmToolbarAttachmentButtonHtml });
    return el;
}

const actions = (el: HTMLElement): string[] =>
    Array.from(el.querySelectorAll('button[data-action]')).map((b) => b.getAttribute('data-action')!);

describe('pruneToolbarForContext', () => {
    it('hides exactly the wiki-only affordances (UX §6)', () => {
        expect([...REPO_FILE_HIDDEN_TOOLBAR_ACTIONS].sort()).toEqual(
            ['image', 'insert-math-display', 'insert-mention', 'insert-tosp', 'insert-video'].sort(),
        );
    });

    it('leaves the wiki toolbar byte-for-byte unchanged (AC8)', () => {
        const el = buildToolbar();
        const before = el.innerHTML;
        pruneToolbarForContext(el, 'wiki');
        expect(el.innerHTML).toBe(before);
    });

    it('removes wiki-only buttons from the DOM (no dead controls, no tab stops) for repo-file', () => {
        const el = buildToolbar();
        expect(actions(el)).toEqual(expect.arrayContaining([...REPO_FILE_HIDDEN_TOOLBAR_ACTIONS]));
        pruneToolbarForContext(el, 'repo-file');
        const left = actions(el);
        for (const hidden of REPO_FILE_HIDDEN_TOOLBAR_ACTIONS) {
            expect(left).not.toContain(hidden);
        }
    });

    it('keeps everything Files Preview renders', () => {
        const el = buildToolbar();
        pruneToolbarForContext(el, 'repo-file');
        expect(actions(el)).toEqual(
            expect.arrayContaining([
                'undo',
                'redo',
                'bold',
                'heading1',
                'bullet-list',
                'task-list',
                'insert-toc',
                'insert-work-item',
                'insert-mermaid',
                'insert-math-inline',
                'link',
                'code',
                'paste-html',
            ]),
        );
    });

    it('collapses separators: none leading, trailing, doubled, or around an empty group', () => {
        const el = buildToolbar();
        pruneToolbarForContext(el, 'repo-file');
        const children = Array.from(el.children);
        expect(children.length).toBeGreaterThan(0);
        expect(children[0].classList.contains('toolbar-separator')).toBe(false);
        expect(children[children.length - 1].classList.contains('toolbar-separator')).toBe(false);
        children.forEach((c, i) => {
            if (c.classList.contains('toolbar-separator')) {
                expect(children[i + 1].classList.contains('toolbar-separator')).toBe(false);
            }
            if (c.classList.contains('toolbar-group')) {
                expect(c.querySelector('button, input')).not.toBeNull();
            }
        });
    });

    it('removes a group that becomes empty together with one adjacent separator', () => {
        const el = document.createElement('div');
        el.innerHTML = `
          <div class="toolbar-group"><button data-action="bold"></button></div>
          <div class="toolbar-separator"></div>
          <div class="toolbar-group"><button data-action="insert-video"></button></div>
          <div class="toolbar-separator"></div>
          <div class="toolbar-group"><button data-action="link"></button></div>`;
        pruneToolbarForContext(el, 'repo-file');
        expect(Array.from(el.children).map((c) => c.className)).toEqual([
            'toolbar-group',
            'toolbar-separator',
            'toolbar-group',
        ]);
        expect(actions(el)).toEqual(['bold', 'link']);
    });
});
