/**
 * Editor context: which Azure DevOps surface the WYSIWYG editor runs on.
 * - `wiki`: Wiki pages (default; everything enabled).
 * - `repo-file`: Repos → Files markdown editing (wiki-only affordances are not offered).
 */
export type WikiEditorContext = 'wiki' | 'repo-file';

/**
 * Toolbar `data-action`s that rely on wiki-only features and are removed in Files (UX §6):
 * attachment upload, @mentions, sub-page index, video embeds and display math do not render in Files Preview.
 */
export const REPO_FILE_HIDDEN_TOOLBAR_ACTIONS: readonly string[] = [
    'image',
    'insert-mention',
    'insert-tosp',
    'insert-video',
    'insert-math-display',
];

const SEPARATOR_CLASS = 'toolbar-separator';
const GROUP_CLASS = 'toolbar-group';

/**
 * Remove controls that do not apply to `context` from the toolbar DOM (no dead controls, no tab stops),
 * then collapse leftover empty groups and doubled / leading / trailing separators.
 * `wiki` is a no-op.
 */
export function pruneToolbarForContext(toolbar: HTMLElement, context: WikiEditorContext): void {
    if (context !== 'repo-file') return;

    for (const action of REPO_FILE_HIDDEN_TOOLBAR_ACTIONS) {
        toolbar.querySelectorAll(`[data-action="${action}"]`).forEach((el) => el.remove());
    }

    for (const child of Array.from(toolbar.children)) {
        if (child.classList.contains(GROUP_CLASS) && !child.querySelector('button, input')) {
            child.remove();
        }
    }

    let previousIsSeparator = true; // a leading separator is as bad as a doubled one
    for (const child of Array.from(toolbar.children)) {
        if (!child.classList.contains(SEPARATOR_CLASS)) {
            previousIsSeparator = false;
            continue;
        }
        if (previousIsSeparator) {
            child.remove();
        } else {
            previousIsSeparator = true;
        }
    }
    const last = toolbar.lastElementChild;
    if (last?.classList.contains(SEPARATOR_CLASS)) last.remove();
}
