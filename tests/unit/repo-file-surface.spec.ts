// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
    decideRepoFileAction,
    evaluateRepoFileSurface,
    findRepoFileHost,
    getSelectedRepoFileTab,
    isRepoFileEditMode,
    type RepoFileEvaluation,
} from '../../src/repo-file-surface';

const visible = (): boolean => true;
const URI = 'inmemory://model/git/6f1c2b/GBmain/README.md';
const HREF = 'https://dev.azure.com/org/proj/_git/repo?path=/README.md&version=GBmain';

interface PageOpts {
    /** true = Commit + Cancel in the command bar; false = view mode (Edit + More actions); 'none' = empty bar (e.g. localized labels). */
    edit?: boolean | 'none';
    /** Existing-file edit shows "Highlight changes"; a new file only has Contents/Preview. Defaults to `edit === true`. */
    diffTab?: boolean;
    tab?: 'contents' | 'preview' | 'diff';
    hostUri?: string | null;
    renameBox?: boolean;
}

function mountPage(opts: PageOpts = {}): void {
    const { edit = true, tab = 'contents', hostUri = URI, renameBox = true } = opts;
    const diffTab = opts.diffTab ?? edit === true;
    const tabAttr = (id: string): string => `id="__bolt-tab-${id}" role="tab" aria-selected="${tab === id}"`;
    const buttons = edit === 'none'
        ? ''
        : edit
        ? '<button><span class="bolt-button-text">Commit</span></button><button><span class="bolt-button-text">Cancel</span></button>'
        : '<button><span class="bolt-button-text">Edit</span></button><button aria-label="More actions"></button>';
    const editorHtml =
        hostUri === null
            ? ''
            : `<div class="repos-file-editor">
                 <div class="monaco-editor" data-uri="${hostUri}"></div>
                 ${renameBox ? `<div class="monaco-editor rename-box" data-uri="${hostUri}"></div>` : ''}
               </div>`;
    document.body.innerHTML = `
      <div class="repos-files-hub-page">
        <div class="repos-files-header"><div class="repos-files-header-commandbar">${buttons}</div></div>
        <div class="bolt-tabbar"><div class="bolt-tabbar-tabs" role="tablist">
          <a ${tabAttr('contents')}>Contents</a>
          <a ${tabAttr('preview')}>Preview</a>
          ${diffTab ? `<a ${tabAttr('diff')}>Highlight changes</a>` : '<a id="__bolt-tab-history" role="tab" aria-selected="false">History</a>'}
        </div></div>
        <div class="page-content"><div class="bolt-card"><div class="bolt-card-content">${editorHtml}</div></div></div>
      </div>`;
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('isRepoFileEditMode (URL does not change between view and edit)', () => {
    it('is true when Commit and Cancel are in the command bar', () => {
        mountPage({ edit: true });
        expect(isRepoFileEditMode(document)).toBe(true);
    });

    it('is false in view mode (Edit / More actions)', () => {
        mountPage({ edit: false });
        expect(isRepoFileEditMode(document)).toBe(false);
    });

    it('is true from the Highlight changes tab alone (locale-independent fallback, DD-003)', () => {
        mountPage({ edit: 'none', diffTab: true });
        expect(isRepoFileEditMode(document)).toBe(true);
    });

    it('is false with neither Commit/Cancel nor the Highlight changes tab', () => {
        mountPage({ edit: 'none', diffTab: false });
        expect(isRepoFileEditMode(document)).toBe(false);
    });

    it('is false on a page without the Files command bar', () => {
        document.body.innerHTML = '<div class="wiki-editor"></div>';
        expect(isRepoFileEditMode(document)).toBe(false);
    });
});

describe('getSelectedRepoFileTab', () => {
    it('reports contents when the Contents tab is selected', () => {
        mountPage({ tab: 'contents' });
        expect(getSelectedRepoFileTab(document)).toBe('contents');
    });

    it.each(['preview', 'diff'] as const)('reports other for the %s tab', (tab) => {
        mountPage({ tab });
        expect(getSelectedRepoFileTab(document)).toBe('other');
    });

    it('is null when there is no tab strip', () => {
        document.body.innerHTML = '<div></div>';
        expect(getSelectedRepoFileTab(document)).toBeNull();
    });
});

describe('findRepoFileHost', () => {
    it('picks the real editor and skips Monaco’s rename-box decoy that shares the data-uri', () => {
        mountPage();
        const host = findRepoFileHost(document, visible)!;
        expect(host.getAttribute('data-uri')).toBe(URI);
        expect(host.classList.contains('rename-box')).toBe(false);
    });

    it('returns null when only the decoy exists or the editor is hidden', () => {
        mountPage();
        document.querySelector('.monaco-editor:not(.rename-box)')!.remove();
        expect(findRepoFileHost(document, visible)).toBeNull();

        mountPage();
        expect(findRepoFileHost(document, () => false)).toBeNull();
    });

    it('ignores Monaco nodes outside .repos-file-editor (wiki editors, overflow-widget nodes)', () => {
        document.body.innerHTML = '<div class="wiki-editor"><div class="monaco-editor" data-uri="x"></div></div>';
        expect(findRepoFileHost(document, visible)).toBeNull();
    });
});

describe('evaluateRepoFileSurface', () => {
    it('is active for a .md file in edit mode on the Contents tab', () => {
        mountPage();
        const ev = evaluateRepoFileSurface(document, HREF, visible);
        expect(ev.state).toBe('active');
        if (ev.state !== 'active') return;
        expect(ev.surface.path).toBe('/README.md');
        expect(ev.surface.dataUri).toBe(URI);
        expect(ev.surface.host.getAttribute('data-uri')).toBe(URI);
        expect(ev.surface.pageContent).toBe(document.querySelector('.page-content'));
        expect(ev.surface.card).toBe(document.querySelector('.bolt-card'));
    });

    it('is active for a new file (empty buffer, Commit/Cancel but no Highlight changes tab)', () => {
        mountPage({ diffTab: false, hostUri: 'inmemory://model/git/6f1c2b/GBmain/docs/new.md' });
        const ev = evaluateRepoFileSurface(
            document,
            'https://dev.azure.com/o/p/_git/r?path=/docs/new.md&version=GBmain',
            visible,
        );
        expect(ev.state).toBe('active');
    });

    it('is absent for non-Markdown files (AC4)', () => {
        mountPage({ hostUri: 'inmemory://model/git/6f1c2b/GBmain/data.json' });
        const ev = evaluateRepoFileSurface(document, 'https://dev.azure.com/o/p/_git/r?path=/data.json', visible);
        expect(ev.state).toBe('absent');
    });

    it('is absent in view mode even though a read-only Monaco is mounted (S5)', () => {
        mountPage({ edit: false });
        expect(evaluateRepoFileSurface(document, HREF, visible).state).toBe('absent');
    });

    it('is absent without a ?path= param or outside Files', () => {
        mountPage();
        expect(evaluateRepoFileSurface(document, 'https://dev.azure.com/o/p/_git/r', visible).state).toBe('absent');
        expect(evaluateRepoFileSurface(document, 'https://dev.azure.com/o/p/_wiki/wikis/W/1/P', visible).state).toBe(
            'absent',
        );
    });

    it.each(['preview', 'diff'] as const)('is suspended on the %s tab (S4), host unmounted by ADO', (tab) => {
        mountPage({ tab, hostUri: null });
        expect(evaluateRepoFileSurface(document, HREF, visible).state).toBe('suspended');
    });

    it.each(['preview', 'diff'] as const)(
        'is suspended on the %s tab even if a Monaco host with the same data-uri is still in the DOM (never mount over ADO’s view)',
        (tab) => {
            mountPage({ tab });
            expect(evaluateRepoFileSurface(document, HREF, visible).state).toBe('suspended');
        },
    );

    it('is pending while the Contents tab is selected but Monaco has not mounted yet', () => {
        mountPage({ hostUri: null });
        expect(evaluateRepoFileSurface(document, HREF, visible).state).toBe('pending');
    });

    it('is pending when the mounted host belongs to another file (mid-navigation)', () => {
        mountPage({ hostUri: 'inmemory://model/git/6f1c2b/GBmain/OTHER.md' });
        expect(evaluateRepoFileSurface(document, HREF, visible).state).toBe('pending');
    });
});

describe('decideRepoFileAction (teardown rule, AC5)', () => {
    const active = (dataUri: string): RepoFileEvaluation => ({
        state: 'active',
        surface: { dataUri, path: '/README.md' } as never,
    });
    const mounted = (suspended = false) => ({ dataUri: URI, suspended });

    it('mounts when nothing is mounted and the surface is active', () => {
        expect(decideRepoFileAction(null, active(URI))).toBe('mount');
    });

    it.each<RepoFileEvaluation>([{ state: 'absent' }, { state: 'suspended' }, { state: 'pending' }])(
        'does nothing when nothing is mounted and the surface is %o',
        (ev) => {
            expect(decideRepoFileAction(null, ev)).toBe('none');
        },
    );

    it('keeps an unchanged mounted surface', () => {
        expect(decideRepoFileAction(mounted(), active(URI))).toBe('keep');
    });

    it('tears down when the edit surface is gone (commit, cancel, leave, non-md)', () => {
        expect(decideRepoFileAction(mounted(), { state: 'absent' })).toBe('teardown');
        expect(decideRepoFileAction(mounted(true), { state: 'absent' })).toBe('teardown');
    });

    it('remounts when file → file swaps the host data-uri', () => {
        expect(decideRepoFileAction(mounted(), active('inmemory://model/git/6f1c2b/GBmain/other.md'))).toBe('remount');
    });

    it('suspends on Preview/Highlight changes and resumes on return to Contents', () => {
        expect(decideRepoFileAction(mounted(false), { state: 'suspended' })).toBe('suspend');
        expect(decideRepoFileAction(mounted(true), { state: 'suspended' })).toBe('keep');
        expect(decideRepoFileAction(mounted(true), active(URI))).toBe('resume');
    });

    it('does not tear down while ADO is momentarily re-rendering (pending)', () => {
        expect(decideRepoFileAction(mounted(), { state: 'pending' })).toBe('keep');
    });
});
