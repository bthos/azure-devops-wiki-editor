import { describe, expect, it } from 'vitest';
import {
    ADO_SURFACE_URL_RE,
    customDomainMatchPatterns,
    detectPageContext,
    getRepoFilePath,
    isMarkdownPath,
    modelUriMatchesPath,
} from '../../src/utils/page-context';

describe('detectPageContext', () => {
    it.each([
        ['https://dev.azure.com/org/proj/_wiki/wikis/W/1/Page', 'wiki'],
        ['https://org.visualstudio.com/proj/_wiki/wikis/W?pagePath=/A', 'wiki'],
        ['https://dev.azure.com/org/proj/_git/repo?path=/README.md', 'repo-file'],
        ['https://dev.azure.com/org/proj/_git/repo', 'repo-file'],
        ['https://org.visualstudio.com/proj/_git/repo?path=/a.md&version=GBmain', 'repo-file'],
        ['https://ado.example.com/tfs/Coll/proj/_GIT/repo?path=/a.md', 'repo-file'],
    ])('%s → %s', (href, expected) => {
        expect(detectPageContext(href)).toBe(expected);
    });

    it.each([
        'https://dev.azure.com/org/proj/_boards/board/t/Team/Stories',
        'https://dev.azure.com/org/proj/_gitfoo/repo',
        'https://dev.azure.com/org/proj/_wikis/x',
        'https://dev.azure.com/org/proj',
    ])('is null for %s', (href) => {
        expect(detectPageContext(href)).toBeNull();
    });
});

describe('getRepoFilePath', () => {
    it('returns the decoded ?path= value', () => {
        expect(getRepoFilePath('https://dev.azure.com/o/p/_git/r?path=/docs/My%20Page.md&version=GBmain')).toBe(
            '/docs/My Page.md',
        );
    });

    it('is null without a path param', () => {
        expect(getRepoFilePath('https://dev.azure.com/o/p/_git/r?version=GBmain')).toBeNull();
        expect(getRepoFilePath('https://dev.azure.com/o/p/_git/r')).toBeNull();
    });
});

describe('isMarkdownPath', () => {
    it.each(['/a.md', '/docs/A.MD', '/notes.markdown', '/x/Y.Markdown'])('accepts %s', (p) => {
        expect(isMarkdownPath(p)).toBe(true);
    });

    it.each(['/a.mdx', '/a.md.txt', '/md', '/a.json', '/a.js', '', null, undefined])('rejects %s', (p) => {
        expect(isMarkdownPath(p as string | null | undefined)).toBe(false);
    });
});

describe('modelUriMatchesPath', () => {
    const base = 'inmemory://model/git/6f1c2b/GBmain';

    it('matches the repo path at the end of the Monaco model uri', () => {
        expect(modelUriMatchesPath(`${base}/docs/readme.md`, '/docs/readme.md')).toBe(true);
    });

    it('matches regardless of percent-encoding of the uri', () => {
        expect(modelUriMatchesPath(`${base}/docs/My%20Page.md`, '/docs/My Page.md')).toBe(true);
        expect(modelUriMatchesPath(`${base}/docs/My Page.md`, '/docs/My Page.md')).toBe(true);
    });

    it('tolerates slashes inside the branch name', () => {
        expect(modelUriMatchesPath('inmemory://model/git/6f1c2b/GBfeature/x/README.md', '/README.md')).toBe(true);
    });

    it('rejects a different file', () => {
        expect(modelUriMatchesPath(`${base}/docs/other.md`, '/docs/readme.md')).toBe(false);
        expect(modelUriMatchesPath(`${base}/docs/xREADME.md`, '/README.md')).toBe(false);
    });

    it('rejects empty input', () => {
        expect(modelUriMatchesPath('', '/a.md')).toBe(false);
        expect(modelUriMatchesPath(`${base}/a.md`, '')).toBe(false);
    });
});

describe('ADO_SURFACE_URL_RE (background SPA injection)', () => {
    it.each([
        'https://dev.azure.com/org/proj/_wiki/wikis/W',
        'https://dev.azure.com/org/proj/_git/repo?path=/a.md',
        'https://org.visualstudio.com/proj/_git/repo',
        'https://org.visualstudio.com/proj/_wiki/wikis/W',
    ])('matches %s', (url) => {
        expect(ADO_SURFACE_URL_RE.test(url)).toBe(true);
    });

    it.each([
        'https://dev.azure.com/org/proj/_boards/board',
        'https://example.com/org/proj/_git/repo',
        'https://dev.azure.com/org/proj/_gitx/repo',
    ])('does not match %s', (url) => {
        expect(ADO_SURFACE_URL_RE.test(url)).toBe(false);
    });
});

describe('customDomainMatchPatterns', () => {
    it('covers wiki and git for a custom domain', () => {
        expect(customDomainMatchPatterns('ado.example.com')).toEqual([
            '*://ado.example.com/*/_wiki/*',
            '*://ado.example.com/*/_git/*',
        ]);
    });
});
