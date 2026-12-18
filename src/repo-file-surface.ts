/**
 * Pure DOM evaluation of the Repos → Files edit surface (no side effects, unit-testable).
 *
 * The URL does not tell view mode from edit mode (`_a=edit` is ignored by ADO), and a React-owned
 * `.page-content` swaps its subtree when the user flips Contents / Preview / Highlight changes, so
 * `main.ts` re-evaluates this on every observer/poll tick and acts on {@link decideRepoFileAction}.
 */

import { detectPageContext, getRepoFilePath, isMarkdownPath, modelUriMatchesPath } from './utils/page-context';

const COMMANDBAR_SELECTOR = '.repos-files-header-commandbar';
const TAB_STRIP_SELECTOR = '.bolt-tabbar-tabs';
const SELECTED_TAB_SELECTOR = '[role="tab"][aria-selected="true"]';
const CONTENTS_TAB_ID = '__bolt-tab-contents';
/** Present only while editing an existing file ("Highlight changes"); locale-independent. */
const DIFF_TAB_ID = '__bolt-tab-diff';
/** `.rename-box` is Monaco's hidden symbol-rename widget; it carries the same `data-uri` as the editor. */
const HOST_SELECTOR = '.repos-file-editor .monaco-editor[data-uri]:not(.rename-box)';

export type RepoFileTab = 'contents' | 'other';

export interface RepoFileSurface {
    /** The `.monaco-editor[data-uri]` node of the file being edited. */
    host: HTMLElement;
    /** The child of `.page-content` that holds ADO's editor; hidden (never removed) while WYSIWYG is on. */
    card: HTMLElement;
    pageContent: HTMLElement;
    /** `host`'s `data-uri`: the identity of the edit surface across ticks. */
    dataUri: string;
    /** Decoded `?path=` of the file. */
    path: string;
}

export type RepoFileEvaluation =
    /** Not a Markdown edit surface (view mode, other file type, other page). */
    | { state: 'absent' }
    /** Edit surface exists but ADO shows its Preview / Highlight changes tab. */
    | { state: 'suspended' }
    /** Contents tab, but Monaco is not (yet) mounted for this file; ADO is mid-render. */
    | { state: 'pending' }
    | { state: 'active'; surface: RepoFileSurface };

export interface MountedRepoFile {
    dataUri: string;
    suspended: boolean;
}

export type RepoFileAction = 'none' | 'mount' | 'keep' | 'suspend' | 'resume' | 'teardown' | 'remount';

/**
 * Edit mode = Commit + Cancel in the command bar (view mode has Edit + More actions), or the
 * "Highlight changes" tab. The button text is English-only (DD-003); the tab id is not, and covers
 * editing an existing file under a localized UI.
 */
export function isRepoFileEditMode(root: ParentNode): boolean {
    const labels = new Set(
        Array.from(root.querySelectorAll(`${COMMANDBAR_SELECTOR} button, ${COMMANDBAR_SELECTOR} [role="button"]`)).map(
            (el) => (el.textContent?.trim() || el.getAttribute('aria-label') || '').toLowerCase(),
        ),
    );
    if (labels.has('commit') && labels.has('cancel')) return true;
    return root.querySelector(`${TAB_STRIP_SELECTOR} [id="${DIFF_TAB_ID}"]`) !== null;
}

/**
 * The tab ADO has selected (Bolt marks it `aria-selected="true"`): `contents`, or `other` for
 * Preview / Highlight changes. `null` when it cannot be told (no tab strip, nothing selected yet).
 */
export function getSelectedRepoFileTab(root: ParentNode): RepoFileTab | null {
    const selected = root.querySelector(`${TAB_STRIP_SELECTOR} ${SELECTED_TAB_SELECTOR}`);
    if (!selected) return null;
    return selected.id === CONTENTS_TAB_ID ? 'contents' : 'other';
}

/** The visible Monaco editor of the Files edit surface, if any. */
export function findRepoFileHost(root: ParentNode, isVisible: (el: HTMLElement) => boolean): HTMLElement | null {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(HOST_SELECTOR))) {
        if (isVisible(el)) return el;
    }
    return null;
}

/** The ancestor of `host` that is a direct child of `pageContent`. */
function childOfContaining(pageContent: HTMLElement, host: HTMLElement): HTMLElement | null {
    let node: HTMLElement | null = host;
    while (node && node.parentElement !== pageContent) node = node.parentElement;
    return node;
}

/**
 * Check order matters: a tab other than Contents is `suspended` even when a Monaco host is still
 * in the DOM (never mount over ADO's Preview / diff view); a missing or mismatching host is only
 * `pending` (ADO is re-rendering or navigating between files), which never tears anything down.
 * An undeterminable tab falls through to the host checks.
 */
export function evaluateRepoFileSurface(
    doc: Document,
    href: string,
    isVisible: (el: HTMLElement) => boolean,
): RepoFileEvaluation {
    if (detectPageContext(href) !== 'repo-file') return { state: 'absent' };
    if (!isRepoFileEditMode(doc)) return { state: 'absent' };
    const path = getRepoFilePath(href);
    if (!path || !isMarkdownPath(path)) return { state: 'absent' };

    if (getSelectedRepoFileTab(doc) === 'other') return { state: 'suspended' };

    const host = findRepoFileHost(doc, isVisible);
    const dataUri = host?.getAttribute('data-uri') ?? '';
    if (!host || !modelUriMatchesPath(dataUri, path)) return { state: 'pending' };

    const pageContent = host.closest<HTMLElement>('.page-content');
    const card = pageContent ? childOfContaining(pageContent, host) : null;
    if (!pageContent || !card) return { state: 'pending' };

    return { state: 'active', surface: { host, card, pageContent, dataUri, path } };
}

/** The single teardown/suspend rule (AC5): what to do given what is mounted and what the DOM now shows. */
export function decideRepoFileAction(mounted: MountedRepoFile | null, ev: RepoFileEvaluation): RepoFileAction {
    if (!mounted) return ev.state === 'active' ? 'mount' : 'none';
    switch (ev.state) {
        case 'absent':
            return 'teardown';
        case 'pending':
            return 'keep';
        case 'suspended':
            return mounted.suspended ? 'keep' : 'suspend';
        case 'active':
            if (ev.surface.dataUri !== mounted.dataUri) return 'remount';
            return mounted.suspended ? 'resume' : 'keep';
    }
}
