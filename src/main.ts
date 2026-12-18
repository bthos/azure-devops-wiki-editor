// Azure DevOps Wiki Editor - Main Content Script
// WYSIWYG: ProseMirror {@link WikiEditor} (Manifest V3 content script).

import {
    isDarkTheme,
    AdoAttachmentService,
    AdoMentionService,
    WikiEditor,
} from './editor-bundle';

import { getWikiInfoFromUrl } from './ado-wiki-api';
import { setupMentionProfileCard } from './plugins/mention-profile-card';
import { postprocessAdoMarkers, preprocessMentions } from './utils/wiki-markers';
import { WIKI_EDITOR_DARK_CLASS, WIKI_EDITOR_ROOT_ID } from './editor/wiki-editor-dom';
import {
    createMonacoSource,
    createTextareaSource,
    findMonacoHost,
    isMonacoBridgeReady,
    isMonacoTextarea,
    type WikiMarkdownSource,
} from './editor-source';
import {
    clearToggleNotice,
    createModeToggle,
    setToggleBusy,
    setToggleMode,
    showToggleNotice,
} from './mode-toggle';
import { detectPageContext } from './utils/page-context';
import { createDebouncedWriter, type DebouncedWriter } from './utils/debounced-writer';
import {
    decideRepoFileAction,
    evaluateRepoFileSurface,
    type RepoFileEvaluation,
    type RepoFileSurface,
} from './repo-file-surface';

declare global {
    interface Window {
        editorObserver?: MutationObserver;
        wikiEditorInstance?: WikiEditor;
        /** Set to `true` after first content-script execution to guard against re-injection. */
        __adoWikiEditorLoaded?: boolean;
    }
}

export {};

const MAX_RETRIES = 10;
let retryCount = 0;
let timeoutId: number | null = null;
let isWysiwygMode = false;
let mentionService: AdoMentionService | null = null;
let attachmentServiceInstance: AdoAttachmentService | null = null;

/** Removes code-block scroll listeners from the previous mount (toggle / re-init). */
let detachCodeBlockScrollListeners: (() => void) | null = null;

const formWikiSubmitHandlers = new WeakMap<HTMLFormElement, () => void>();

function getMarkdownFromEditorInstance(inst: WikiEditor): string {
    return inst.getMarkdown();
}

/**
 * Toggles {@link WIKI_EDITOR_DARK_CLASS} on the editor root — needed by widget code, e.g.
 * `wikiEditorShellIsDark` in `wiki-mermaid-code-block-widget.ts` — and, when the popup's manual
 * Editor theme override is active, stamps it as `data-wiki-editor-theme` on the surrounding
 * `.wiki-editor` container.
 *
 * The chrome outside the ProseMirror root (the WYSIWYG/Markdown toggle bar in
 * `custom-styles.css`) otherwise reads ADO's own `body[data-theme]` attribute directly. Because
 * `data-wiki-editor-theme` is set directly on `.wiki-editor` — an ancestor of the toggle bar —
 * a same-element CSS rule keyed on it wins over whatever would be inherited from `body`, in both
 * directions (forcing dark on an ADO-light page, or forcing light on an ADO-dark page).
 *
 * In `'auto'` mode the attribute is removed so the `body[data-theme]` tokens (including the
 * High Contrast Dark/Light variants) keep applying unchanged.
 *
 * Repos → Files has no `.wiki-editor` ancestor: the caller passes `extraScopes` (the toggle and
 * the root itself) that carry the attribute instead.
 */
function setEditorDarkThemeClass(
    editorDiv: HTMLElement,
    preference: EditorThemePreference,
    extraScopes: readonly HTMLElement[] = [],
): void {
    const useDarkTheme = preference === 'auto' ? isDarkTheme() : preference === 'dark';
    editorDiv.classList.toggle(WIKI_EDITOR_DARK_CLASS, useDarkTheme);
    const scopes = [editorDiv.closest('.wiki-editor'), ...extraScopes];
    for (const scope of scopes) {
        if (preference === 'auto') {
            scope?.removeAttribute('data-wiki-editor-theme');
        } else {
            scope?.setAttribute('data-wiki-editor-theme', preference);
        }
    }
}

type EditorThemePreference = 'auto' | 'light' | 'dark';

/** Reads the popup's editor-theme override (`editorTheme` in `chrome.storage.sync`); defaults to `'auto'` (follow ADO). */
function getEditorThemePreference(): Promise<EditorThemePreference> {
    return new Promise((resolve) => {
        if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
            resolve('auto');
            return;
        }
        chrome.storage.sync.get(['editorTheme'], (result) => {
            resolve(result.editorTheme === 'light' || result.editorTheme === 'dark' ? result.editorTheme : 'auto');
        });
    });
}

/** Reads the popup's toggle-position setting (`togglePosition` in `chrome.storage.sync`); defaults to `'right'`. */
function getTogglePosition(): Promise<string> {
    return new Promise((resolve) => {
        if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
            resolve('right');
            return;
        }
        chrome.storage.sync.get(['togglePosition'], (result) => {
            resolve(result.togglePosition || 'right');
        });
    });
}

function isElementVisible(element: HTMLElement): boolean {
    return !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length) &&
        window.getComputedStyle(element).display !== 'none';
}

function findClosest(element: HTMLElement, selector: string): HTMLElement | null {
    let currentElement = element;
    while (currentElement && !currentElement.matches(selector)) {
        currentElement = currentElement.parentElement as HTMLElement;
        if (!currentElement) {
            return null;
        }
    }
    return currentElement;
}

function syncEditorToSource(source: WikiMarkdownSource): void {
    if (window.wikiEditorInstance) {
        let content = getMarkdownFromEditorInstance(window.wikiEditorInstance);

        content = postprocessAdoMarkers(content);

        if (attachmentServiceInstance) {
            content = attachmentServiceInstance.markdownRestoreRelativeAttachmentPaths(content);
        }

        if (mentionService) {
            content = mentionService.restoreMentions(content);
        }

        source.setValue(content);
    }
}

/**
 * ADO's own formatting toolbar: `.wiki-markdown-toolbar` (classic textarea editor) or
 * `.wiki-modern-toolbar` (Monaco "Modern Wiki editor", where it is a direct child of
 * `.wiki-editor` and nests a same-class inner element, hidden along with its parent).
 */
const ADO_TOOLBAR_SELECTOR = '.we-toolbar-container, .wiki-markdown-toolbar, .wiki-modern-toolbar';

function setAdoToolbarsDisplay(wikiEditor: HTMLElement, display: '' | 'none'): void {
    const toolbars = new Set<Element>([
        ...Array.from(wikiEditor.querySelectorAll(ADO_TOOLBAR_SELECTOR)),
        ...Array.from(document.querySelectorAll('.wiki-markdown-toolbar')),
    ]);
    toolbars.forEach((el) => {
        (el as HTMLElement).style.display = display;
    });
}

function enableWysiwygMode(source: WikiMarkdownSource, wikiEditor: HTMLElement): void {
    isWysiwygMode = true;

    setAdoToolbarsDisplay(wikiEditor, 'none');

    const previewContainer = wikiEditor.querySelector('.we-text-preview-container');
    if (previewContainer) {
        (previewContainer as HTMLElement).style.display = 'none';
    }

    source.container.style.display = 'none';

    let editorDiv = document.querySelector(`#${WIKI_EDITOR_ROOT_ID}`) as HTMLElement;
    if (!editorDiv) {
        editorDiv = document.createElement('div');
        editorDiv.id = WIKI_EDITOR_ROOT_ID;
        wikiEditor.appendChild(editorDiv);
    }
    editorDiv.style.display = 'block';

    if (window.wikiEditorInstance) {
        try {
            window.wikiEditorInstance.destroy();
        } catch (e) {
            console.warn('Error destroying editor:', e);
        }
        window.wikiEditorInstance = undefined;
        editorDiv.innerHTML = '';
    }

    void initializeEditor(source, editorDiv);

    updateToggleLabels(true);
}

function disableWysiwygMode(source: WikiMarkdownSource, wikiEditor: HTMLElement): void {
    isWysiwygMode = false;

    syncEditorToSource(source);

    setAdoToolbarsDisplay(wikiEditor, '');

    const previewContainer = wikiEditor.querySelector('.we-text-preview-container');
    if (previewContainer) {
        (previewContainer as HTMLElement).style.display = '';
    }

    source.container.style.display = '';

    const editorDiv = document.querySelector(`#${WIKI_EDITOR_ROOT_ID}`);
    if (editorDiv) {
        (editorDiv as HTMLElement).style.display = 'none';
    }

    source.afterShow();

    updateToggleLabels(false);
}

function updateToggleLabels(isWysiwyg: boolean): void {
    const mdLabel = document.querySelector('.toggle-label.markdown-label');
    const wysiwygLabel = document.querySelector('.toggle-label.wysiwyg-label');

    if (mdLabel && wysiwygLabel) {
        if (isWysiwyg) {
            mdLabel.classList.remove('active');
            wysiwygLabel.classList.add('active');
        } else {
            mdLabel.classList.add('active');
            wysiwygLabel.classList.remove('active');
        }
    }
}

/**
 * Keeps the caret visible when typing inside a code block that scrolls horizontally.
 * Returns the function that removes the listeners (null when the editor has no `.ProseMirror` yet).
 */
function bindCodeBlockScrollListeners(editorDiv: HTMLElement): (() => void) | null {
    const proseMirror = editorDiv.querySelector('.ProseMirror');
    if (!proseMirror) {
        return null;
    }

    const scrollCodeBlockToCursor = () => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const range = selection.getRangeAt(0);
        const cursorNode = range.startContainer;
        const cursorPre =
            cursorNode.nodeType === Node.TEXT_NODE
                ? cursorNode.parentElement?.closest('pre')
                : cursorNode.nodeType === Node.ELEMENT_NODE
                  ? (cursorNode as Element).closest('pre')
                  : null;

        if (cursorPre) {
            const cursorRect = range.getBoundingClientRect();
            const preRect = cursorPre.getBoundingClientRect();
            const pre = cursorPre as HTMLElement;

            const cursorLeft = cursorRect.left - preRect.left + pre.scrollLeft;

            if (cursorLeft < pre.scrollLeft) {
                pre.scrollLeft = Math.max(0, cursorLeft - 20);
            } else if (cursorLeft > pre.scrollLeft + pre.clientWidth - 20) {
                pre.scrollLeft = cursorLeft - pre.clientWidth + 20;
            }
        }
    };

    const onInput = () => setTimeout(scrollCodeBlockToCursor, 50);
    const onSelectionChange = () => setTimeout(scrollCodeBlockToCursor, 50);
    proseMirror.addEventListener('input', onInput);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
        proseMirror.removeEventListener('input', onInput);
        document.removeEventListener('selectionchange', onSelectionChange);
    };
}

async function initializeEditor(source: WikiMarkdownSource, editorDiv: HTMLElement): Promise<void> {
    detachCodeBlockScrollListeners?.();
    detachCodeBlockScrollListeners = null;

    const form = findClosest(source.container, 'form');

    const editorThemePreference = await getEditorThemePreference();

    const wikiInfo = getWikiInfoFromUrl();
    let attachmentService: AdoAttachmentService | null = null;
    attachmentServiceInstance = null;

    if (wikiInfo) {
        const wikiContext = {
            org: wikiInfo.org,
            projectId: wikiInfo.projectId,
            wikiId: wikiInfo.wikiIdentifier,
            wikiVersion: wikiInfo.version,
        };

        attachmentService = new AdoAttachmentService(wikiContext);
        attachmentServiceInstance = attachmentService;
        mentionService = new AdoMentionService(wikiContext);
    }

    try {
        let content = source.getValue();
        if (mentionService) {
            content = await mentionService.resolveMentions(content);
        }
        content = preprocessMentions(content);
        if (attachmentService) {
            await attachmentService.hydrateRepositoryId();
            content = attachmentService.rewriteMarkdownToDisplayUrls(content);
        }

        let wikiRef!: WikiEditor;
        wikiRef = new WikiEditor(editorDiv, content, {
            attachmentService: attachmentService ?? undefined,
            mentionService: mentionService ?? undefined,
            onDocChanged: () => {
                if (!isWysiwygMode) return;
                let processedContent = wikiRef.getMarkdown();
                processedContent = postprocessAdoMarkers(processedContent);
                if (attachmentService) {
                    processedContent = attachmentService.markdownRestoreRelativeAttachmentPaths(processedContent);
                }
                if (mentionService) {
                    processedContent = mentionService.restoreMentions(processedContent);
                }
                source.setValue(processedContent);
            },
        });
        window.wikiEditorInstance = wikiRef;

        setupMentionProfileCard(editorDiv, mentionService);

        setEditorDarkThemeClass(editorDiv, editorThemePreference);

        if (form instanceof HTMLFormElement) {
            const prevSubmit = formWikiSubmitHandlers.get(form);
            if (prevSubmit) {
                form.removeEventListener('submit', prevSubmit);
            }
            const submitHandler = () => {
                syncEditorToSource(source);
            };
            form.addEventListener('submit', submitHandler);
            formWikiSubmitHandlers.set(form, submitHandler);
        }

        detachCodeBlockScrollListeners = bindCodeBlockScrollListeners(editorDiv);

        console.log('WikiEditor initialized');
    } catch (error) {
        console.error('Failed to initialize WikiEditor:', error);
    }
}

let warnedNoMonacoModel = false;

/**
 * Finds the edit surface: the classic `<textarea>`, or Monaco when the "Modern Wiki editor"
 * preview feature is on. Monaco's hidden `inputarea` textarea also matches
 * `.we-ta-container textarea` but holds only ~10 lines around the cursor, so it is skipped and
 * the full document is read from the Monaco model through the MAIN-world bridge instead.
 */
function findMarkdownSource(): WikiMarkdownSource | null {
    const textareas = document.querySelectorAll('.we-ta-container textarea');
    for (let i = 0; i < textareas.length; i++) {
        const textarea = textareas[i] as HTMLTextAreaElement;
        if (!isMonacoTextarea(textarea) && isElementVisible(textarea)) {
            return createTextareaSource(textarea);
        }
    }

    const monacoHost = findMonacoHost(document, isElementVisible);
    if (!monacoHost || !isMonacoBridgeReady()) {
        return null;
    }
    const source = createMonacoSource(monacoHost);
    if (!source && !warnedNoMonacoModel) {
        warnedNoMonacoModel = true;
        console.warn('Azure DevOps Wiki Editor: Monaco editor found but its model is not reachable; WYSIWYG toggle not added.');
    }
    return source;
}

function setupWikiEditor(): void {
    // Drive setup off live DOM state, not a sticky latch. Our toggle lives
    // inside ADO's React tree, so it is present iff the *current* edit surface
    // is already wired up. After a SPA navigation ADO unmounts the old page
    // (and our toggle with it), so this correctly returns false on the new page.
    if (document.querySelector('#wysiwyg-toggle-container')) {
        if (timeoutId !== null) {
            window.clearTimeout(timeoutId);
            timeoutId = null;
        }
        return;
    }

    const source = findMarkdownSource();
    if (!source) {
        // View mode (or still rendering): no edit surface yet. The always-on
        // MutationObserver stays connected as the durable trigger and re-enters
        // here the instant the user clicks "Edit"; armPoll() supplies a bounded
        // backstop poll for visibility flips that emit no DOM mutations.
        return;
    }

    const wikiEditor = (source.container.closest('.wiki-editor') ??
        document.querySelector('.wiki-editor')) as HTMLElement | null;
    if (!wikiEditor) {
        return;
    }

    // Insert the toggle synchronously so #wysiwyg-toggle-container exists right
    // away — this blocks the observer/poll from re-entering and double-mounting
    // while the async storage read below is in flight. Position is a cosmetic
    // attribute, so default to 'right' and refine it once storage resolves.
    const toggle = createModeToggle('right', 'wiki');
    wikiEditor.insertBefore(toggle, wikiEditor.firstChild);

    const toggleInput = document.querySelector('#wysiwyg-toggle-input') as HTMLInputElement;
    if (toggleInput) {
        toggleInput.addEventListener('change', function () {
            if (this.checked) {
                enableWysiwygMode(source, wikiEditor);
            } else {
                disableWysiwygMode(source, wikiEditor);
            }
        });
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['togglePosition'], function (result) {
            const position = result.togglePosition || 'right';
            toggle.setAttribute('data-position', position);
        });
    }
}

// ── Repos → Files ─────────────────────────────────────────────────────────────
//
// The Files edit surface differs from the wiki's in three ways that shape this section:
//  - ADO's React tree owns `.page-content` and swaps its children when the user flips
//    Contents / Preview / Highlight changes, so our toggle and root are foreign nodes there and
//    must be reconciled on every observer/poll tick (see `repo-file-surface.ts`).
//  - Monaco is the only editor and ADO's own Commit reads its model, so every WYSIWYG edit is
//    written (debounced) to that model; we never commit anything ourselves.
//  - There is no wiki here: no attachment / mention services, no wiki API calls.

const REPO_FILE_INIT_FAILURE_NOTICE = "Couldn't open the WYSIWYG editor for this file. The Markdown is unchanged.";
const REPO_FILE_INIT_FAILURE_NOTICE_TTL_MS = 8000;
const REPO_FILE_IMAGE_NOTICE_TTL_MS = 6000;

interface RepoFileMount {
    /** `data-uri` of the Monaco host this mount belongs to: the identity of the edit surface. */
    readonly dataUri: string;
    readonly source: WikiMarkdownSource;
    readonly toggle: HTMLElement;
    readonly root: HTMLElement;
    readonly writer: DebouncedWriter;
    /** Settings (position, theme) have been read and applied; the editor waits for them. */
    settingsReady: Promise<void>;
    /** The child of `.page-content` holding ADO's editor; replaced by React at times, so refreshed from each evaluation. */
    card: HTMLElement;
    /** Inline `display` of `card` before WYSIWYG hid it. */
    cardDisplay: string;
    cardHidden: boolean;
    editor: WikiEditor | null;
    detachScrollListeners: (() => void) | null;
    /** The user's chosen mode; also what returning to the Contents tab restores. */
    wysiwyg: boolean;
    /** ADO shows Preview / Highlight changes: toggle and root are hidden. */
    suspended: boolean;
    /** Bumped to abandon an in-flight asynchronous editor init. */
    initSeq: number;
    disposers: Array<() => void>;
}

let repoFile: RepoFileMount | null = null;

/** Last chosen mode per file (host `data-uri`) for the life of the page; a different file starts in Markdown. */
const lastModeByDataUri = new Map<string, boolean>();

/**
 * Visibility predicate for the Monaco host. While WYSIWYG hides ADO's card the host is invisible by
 * our own doing, yet it must still be found: otherwise a file → file switch inside that same card
 * would read as "pending" forever and the previous file's WYSIWYG would stay.
 */
function isRepoFileHostVisible(el: HTMLElement): boolean {
    return isElementVisible(el) || (repoFile !== null && repoFile.cardHidden && repoFile.card.contains(el));
}

/** Resolves after the next paint (or 100 ms, whichever is first: rAF does not run in background tabs). */
function afterNextPaint(): Promise<void> {
    return new Promise((resolve) => {
        const timer = window.setTimeout(resolve, 100);
        window.requestAnimationFrame(() => {
            window.clearTimeout(timer);
            window.setTimeout(resolve, 0);
        });
    });
}

function hideRepoFileCard(mount: RepoFileMount): void {
    if (mount.cardHidden) return;
    mount.cardDisplay = mount.card.style.display;
    mount.card.style.display = 'none';
    mount.cardHidden = true;
}

function restoreRepoFileCard(mount: RepoFileMount): void {
    if (!mount.cardHidden) return;
    mount.card.style.display = mount.cardDisplay;
    mount.cardHidden = false;
}

/** Moves focus out of nodes about to be hidden or removed, to the ADO tab that was clicked (else Commit). */
function rescueRepoFileFocus(mount: RepoFileMount): void {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !(mount.root.contains(active) || mount.toggle.contains(active))) {
        return;
    }
    const target =
        document.querySelector<HTMLElement>('.bolt-tabbar-tabs [role="tab"][aria-selected="true"]') ??
        document.querySelector<HTMLElement>('.repos-files-header-commandbar button');
    if (target) {
        target.focus({ preventScroll: true });
    } else {
        active.blur();
    }
}

function destroyRepoFileEditor(mount: RepoFileMount): void {
    mount.detachScrollListeners?.();
    mount.detachScrollListeners = null;
    if (mount.editor) {
        try {
            mount.editor.destroy();
        } catch (e) {
            console.warn('Error destroying editor:', e);
        }
        mount.editor = null;
    }
    mount.root.replaceChildren();
    mount.root.removeAttribute('aria-busy');
}

/** The write-back: ProseMirror → Markdown → Monaco model (a no-op when the model already holds the text). */
function writeRepoFileModel(mount: RepoFileMount): void {
    if (!mount.editor) return;
    mount.source.setValue(postprocessAdoMarkers(mount.editor.getMarkdown()));
}

async function initializeRepoFileEditor(mount: RepoFileMount): Promise<void> {
    const seq = ++mount.initSeq;
    await Promise.all([afterNextPaint(), mount.settingsReady]);
    if (repoFile !== mount || mount.initSeq !== seq) {
        return; // suspended, reverted or torn down while loading
    }

    try {
        destroyRepoFileEditor(mount);
        mount.root.setAttribute('aria-busy', 'true');
        const markdown = preprocessMentions(mount.source.getValue());
        mount.editor = new WikiEditor(mount.root, markdown, {
            context: 'repo-file',
            onNotice: (message) => showToggleNotice(mount.toggle, message, REPO_FILE_IMAGE_NOTICE_TTL_MS, 'info'),
            onDocChanged: () => mount.writer.schedule(),
        });
        mount.detachScrollListeners = bindCodeBlockScrollListeners(mount.root);
        mount.root.removeAttribute('aria-busy');
        setToggleBusy(mount.toggle, false);
    } catch (error) {
        console.error('Failed to initialize WikiEditor for a repository file:', error);
        disableRepoFileWysiwyg(mount);
        showToggleNotice(mount.toggle, REPO_FILE_INIT_FAILURE_NOTICE, REPO_FILE_INIT_FAILURE_NOTICE_TTL_MS, 'error');
    }
}

/** Focus stays where it is (the switch): a keyboard toggle must not move it, and neither must Monaco's relayout. */
function enableRepoFileWysiwyg(mount: RepoFileMount): void {
    mount.wysiwyg = true;
    lastModeByDataUri.set(mount.dataUri, true);

    clearToggleNotice(mount.toggle);
    setToggleMode(mount.toggle, true);
    setToggleBusy(mount.toggle, true);
    hideRepoFileCard(mount);
    mount.root.setAttribute('aria-busy', 'true');
    mount.root.style.display = '';

    void initializeRepoFileEditor(mount);
}

function disableRepoFileWysiwyg(mount: RepoFileMount): void {
    mount.wysiwyg = false;
    lastModeByDataUri.set(mount.dataUri, false);
    mount.initSeq++;

    mount.writer.flush();
    destroyRepoFileEditor(mount);

    clearToggleNotice(mount.toggle);
    setToggleMode(mount.toggle, false);
    setToggleBusy(mount.toggle, false);
    mount.root.style.display = 'none';
    restoreRepoFileCard(mount);

    mount.source.afterShow();
}

function mountRepoFile(surface: RepoFileSurface): void {
    // A second content-script run (background re-injection + declarative injection) has its own module
    // state; the DOM is the cross-run truth, so never mount a second editor over an existing toggle.
    if (document.getElementById('wysiwyg-toggle-container')) {
        return;
    }
    if (!isMonacoBridgeReady()) {
        return;
    }
    const source = createMonacoSource(surface.host, document, { container: surface.card, strict: true });
    if (!source) {
        if (!warnedNoMonacoModel) {
            warnedNoMonacoModel = true;
            console.warn('Azure DevOps Wiki Editor: Monaco editor found but its model is not reachable; WYSIWYG toggle not added.');
        }
        return;
    }

    const toggle = createModeToggle('right', 'repo-file');
    const root = document.createElement('div');
    root.id = WIKI_EDITOR_ROOT_ID;
    root.setAttribute('data-context', 'repo-file');
    root.style.display = 'none';

    const mount: RepoFileMount = {
        dataUri: surface.dataUri,
        source,
        toggle,
        root,
        writer: createDebouncedWriter(() => writeRepoFileModel(mount)),
        settingsReady: Promise.resolve(),
        card: surface.card,
        cardDisplay: '',
        cardHidden: false,
        editor: null,
        detachScrollListeners: null,
        wysiwyg: false,
        suspended: false,
        initSeq: 0,
        disposers: [],
    };

    // Toggle first in `.page-content` (first focusable there), root right after the card so React's
    // reconciliation of the card itself is unaffected.
    surface.pageContent.insertBefore(toggle, surface.pageContent.firstChild);
    surface.card.after(root);
    repoFile = mount;

    setEditorDarkThemeClass(root, 'auto', [root, toggle]);
    mount.settingsReady = Promise.all([getTogglePosition(), getEditorThemePreference()]).then(([position, preference]) => {
        if (repoFile !== mount) return;
        toggle.setAttribute('data-position', position);
        setEditorDarkThemeClass(root, preference, [root, toggle]);
    });

    const input = toggle.querySelector<HTMLInputElement>('#wysiwyg-toggle-input');
    input?.addEventListener('change', () => {
        if (input.checked) {
            enableRepoFileWysiwyg(mount);
        } else {
            disableRepoFileWysiwyg(mount);
        }
    });

    // ADO's Commit / Preview read the Monaco model on pointerdown → click: get the last keystrokes in first.
    const flush = (): void => mount.writer.flush();
    root.addEventListener('focusout', flush);
    document.addEventListener('visibilitychange', flush);
    document.addEventListener('pointerdown', flush, true);
    mount.disposers.push(() => {
        document.removeEventListener('visibilitychange', flush);
        document.removeEventListener('pointerdown', flush, true);
    });

    if (lastModeByDataUri.get(surface.dataUri) === true) {
        enableRepoFileWysiwyg(mount);
    }
}

/**
 * `ended`: the edit session is over (Commit, Cancel, leave, file → file): pending text is dropped and
 * the file's remembered mode forgotten. `detached`: React rebuilt the DOM under us but the session
 * continues: pending text is written first and the mode is kept for the re-mount.
 */
function teardownRepoFile(reason: 'ended' | 'detached'): void {
    const mount = repoFile;
    if (!mount) return;
    repoFile = null;
    mount.initSeq++;

    if (reason === 'detached') {
        mount.writer.flush();
    } else {
        mount.writer.cancel();
        lastModeByDataUri.delete(mount.dataUri);
    }
    rescueRepoFileFocus(mount);
    destroyRepoFileEditor(mount);
    mount.disposers.forEach((dispose) => dispose());
    restoreRepoFileCard(mount);
    clearToggleNotice(mount.toggle);
    mount.toggle.remove();
    mount.root.remove();
}

function suspendRepoFile(mount: RepoFileMount): void {
    mount.initSeq++;
    mount.writer.flush();
    rescueRepoFileFocus(mount);
    // The editor is rebuilt from the model on return (D11), so there is nothing worth keeping alive.
    destroyRepoFileEditor(mount);
    mount.suspended = true;
    restoreRepoFileCard(mount);
    clearToggleNotice(mount.toggle);
    setToggleBusy(mount.toggle, false);
    mount.root.style.display = 'none';
    mount.toggle.style.display = 'none';
}

function resumeRepoFile(mount: RepoFileMount): void {
    mount.suspended = false;
    mount.toggle.style.display = '';
    setToggleMode(mount.toggle, mount.wysiwyg);
    if (mount.wysiwyg) {
        enableRepoFileWysiwyg(mount);
    }
}

/** Fresh-DOM rule: ADO may have recreated the editor card; always bind to the one in the current DOM. */
function adoptRepoFileCard(mount: RepoFileMount, card: HTMLElement): void {
    if (mount.card === card) return;
    restoreRepoFileCard(mount);
    mount.card = card;
    if (mount.wysiwyg && !mount.suspended) {
        hideRepoFileCard(mount);
    }
}

/**
 * Our nodes are still wired into the page that `ev` describes. False once React rebuilt
 * `.page-content` (toggle/root detached or re-parented), e.g. after Preview → Contents.
 */
function isRepoFileMountIntact(mount: RepoFileMount, ev: RepoFileEvaluation): boolean {
    if (!mount.toggle.isConnected || !mount.root.isConnected) return false;
    if (ev.state !== 'active') return true;
    const { pageContent } = ev.surface;
    return mount.toggle.parentElement === pageContent && mount.root.parentElement === pageContent;
}

/** Runs on every observer/poll tick (also while mounted): brings the mounted state in line with the DOM. */
function reconcileRepoFile(): void {
    const ev = evaluateRepoFileSurface(document, window.location.href, isRepoFileHostVisible);

    if (repoFile && !isRepoFileMountIntact(repoFile, ev)) {
        teardownRepoFile('detached');
    }

    const action = decideRepoFileAction(
        repoFile && { dataUri: repoFile.dataUri, suspended: repoFile.suspended },
        ev,
    );

    switch (action) {
        case 'mount':
            if (ev.state === 'active') mountRepoFile(ev.surface);
            break;
        case 'keep':
            if (repoFile && ev.state === 'active') adoptRepoFileCard(repoFile, ev.surface.card);
            break;
        case 'suspend':
            if (repoFile) suspendRepoFile(repoFile);
            break;
        case 'resume':
            if (repoFile && ev.state === 'active') {
                adoptRepoFileCard(repoFile, ev.surface.card);
                resumeRepoFile(repoFile);
            }
            break;
        case 'teardown':
            teardownRepoFile('ended');
            break;
        case 'remount':
            teardownRepoFile('ended');
            if (ev.state === 'active') mountRepoFile(ev.surface);
            break;
        case 'none':
            break;
    }
}

function setupEditor(): void {
    if (detectPageContext(window.location.href) === 'repo-file') {
        reconcileRepoFile();
        return;
    }

    // Navigated away from Files (SPA): the page we mounted on is gone.
    teardownRepoFile('ended');
    setupWikiEditor();
}

function armPoll(): void {
    // Bounded backstop poll. The MutationObserver is the primary trigger; this
    // covers edit-mode transitions that change visibility without emitting a DOM
    // mutation. Re-armed on every (re)bootstrap and SPA navigation so each new
    // page gets a fresh grace period.
    if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
    }
    retryCount = 0;

    const tick = (): void => {
        timeoutId = null;
        setupEditor();
        if (document.querySelector('#wysiwyg-toggle-container')) {
            return; // mounted — stop polling
        }
        if (retryCount < MAX_RETRIES) {
            retryCount++;
            timeoutId = window.setTimeout(tick, 500);
        }
    };

    tick();
}

/** True when every mutation happened inside our own Files nodes (typing in the WYSIWYG, notices): nothing to reconcile. */
function isOwnRepoFileMutationBatch(mutations: MutationRecord[]): boolean {
    const mount = repoFile;
    return (
        mount !== null &&
        mutations.every((mutation) => mount.root.contains(mutation.target) || mount.toggle.contains(mutation.target))
    );
}

function observeDOM(): void {
    // Connect the observer once and keep it connected for the lifetime of the
    // document. ADO renders the wiki as a SPA, so document.body persists across
    // in-app navigations; a single long-lived observer re-detects each new edit
    // surface without us tearing down and reconnecting on every route change.
    if (!window.editorObserver) {
        window.editorObserver = new MutationObserver((mutations) => {
            if (isOwnRepoFileMutationBatch(mutations)) {
                return;
            }
            setupEditor();
        });

        window.editorObserver.observe(document.body, {
            childList: true,
            subtree: true,
        });
    }

    armPoll();
}

/**
 * Re-arm editor setup after an in-document SPA navigation (pushState /
 * replaceState / popstate). Azure DevOps renders the wiki and Repos → Files as
 * a single-page app, so navigating between pages never triggers the declarative
 * content-script injection. In the wiki our toggle lives inside ADO's React tree
 * and is unmounted when the old page tears down, so we don't remove anything
 * ourselves — we just re-arm the bounded poll. On Files our nodes are foreign
 * to React, so `setupEditor` reconciles them on every tick. The always-on
 * MutationObserver (kept connected by observeDOM) does the heavy lifting of
 * detecting the new edit surface.
 *
 * Safe to call on every history event: if the current edit surface is still
 * mounted (e.g. ADO updated the URL while the user keeps editing), setupEditor
 * keeps it as is, so re-arming is a no-op — and we deliberately do NOT touch
 * isWysiwygMode, which would corrupt an active edit.
 */
function handleSpaNavigation(): void {
    if (detectPageContext(window.location.href) === null) {
        // Navigated away from the wiki / Files — leave the observer running but don't poll.
        return;
    }

    observeDOM();
}

/** Re-applies the popup's editor-theme override to the mounted editor without a page refresh. */
function handleEditorThemeChange(): void {
    const editorDiv = document.querySelector(`#${WIKI_EDITOR_ROOT_ID}`) as HTMLElement | null;
    if (!editorDiv) {
        return;
    }

    void getEditorThemePreference().then((preference) => {
        // Files has no `.wiki-editor` ancestor: the toggle and the root carry the theme attribute themselves.
        const mount = repoFile;
        const extraScopes = mount && mount.root === editorDiv ? [editorDiv, mount.toggle] : [];
        setEditorDarkThemeClass(editorDiv, preference, extraScopes);
    });
}

/** Re-applies the popup's toggle-position setting to the mounted toggle without a page refresh. */
function handleTogglePositionChange(position: string): void {
    const toggle = document.querySelector('#wysiwyg-toggle-container') as HTMLElement | null;
    toggle?.setAttribute('data-position', position || 'right');
}

if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') {
            return;
        }
        if (changes.editorTheme) {
            handleEditorThemeChange();
        }
        if (changes.togglePosition) {
            handleTogglePositionChange(changes.togglePosition.newValue as string);
        }
    });
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────
//
// The content script runs inside an IIFE (esbuild `format: 'iife'`).  When the
// background service worker re-injects content.js via `chrome.scripting.executeScript`
// after a SPA navigation, the IIFE runs a second time with fresh local variables.
// `window.__adoWikiEditorLoaded` is the cross-run sentinel on the shared `window`
// object so the second run can disconnect the stale observer and restart cleanly.
//
// On first load we also wire up pushState / replaceState monkeypatches so that
// in-document wiki-page-to-wiki-page navigations are handled entirely within the
// content script, without needing a background round-trip.

if (window.__adoWikiEditorLoaded) {
    // ── Re-injection path ────────────────────────────────────────────────────
    // The IIFE already ran in this frame (declarative load, or a prior background
    // injection on the first SPA arrival). observeDOM() is idempotent: it reuses
    // the existing long-lived observer and just re-arms the bounded poll, so a
    // fresh edit surface is still picked up.
    observeDOM();
} else {
    // ── First-load path ───────────────────────────────────────────────────────
    window.__adoWikiEditorLoaded = true;

    // Register SPA navigation listeners once so they persist across in-document
    // route changes without accumulating duplicate handlers.
    window.addEventListener('popstate', handleSpaNavigation);

    // Monkeypatch History API to catch pushState / replaceState navigation.
    // Both methods are bound to `history` before wrapping so the originals are
    // called with the correct receiver regardless of `this` at call sites.
    const origPushState = history.pushState.bind(history) as typeof history.pushState;
    const origReplaceState = history.replaceState.bind(history) as typeof history.replaceState;

    history.pushState = function (...args: Parameters<typeof history.pushState>): void {
        origPushState(...args);
        window.dispatchEvent(new Event('__adoWikiEditorNavigate'));
    };

    history.replaceState = function (...args: Parameters<typeof history.replaceState>): void {
        origReplaceState(...args);
        window.dispatchEvent(new Event('__adoWikiEditorNavigate'));
    };

    window.addEventListener('__adoWikiEditorNavigate', handleSpaNavigation);

    // Normal document-load bootstrap.
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', observeDOM);
    } else {
        observeDOM();
    }
}
