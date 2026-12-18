/**
 * Which Azure DevOps surface the content script is running on, derived from the URL.
 *
 * - `wiki`: `/_wiki/` — the original wiki editor.
 * - `repo-file`: `/_git/` — Repos → Files (Markdown file editing).
 *
 * Single source of truth for the URL → surface mapping: `background.ts` (SPA injection, custom
 * domains) and `main.ts` import from here. `public/manifest.json` and `public/popup.js` (plain JS,
 * not bundled) repeat the same two path segments as literal match patterns; `manifest-matches.spec.ts`
 * pins the manifest.
 */

export type PageContext = 'wiki' | 'repo-file';

const SEGMENT_CONTEXT: Record<string, PageContext> = {
    _wiki: 'wiki',
    _git: 'repo-file',
};

/**
 * Built-in ADO hosts with a `/_wiki/` or `/_git/` path segment; decides whether an SPA navigation
 * warrants injecting the content script (custom domains get declarative registration instead).
 */
export const ADO_SURFACE_URL_RE = /\/\/(?:[^/]+\.)?(?:dev\.azure\.com|visualstudio\.com)\/.*\/(?:_wiki|_git)\//i;

/** Content-script match patterns for a user-added custom domain: wiki first, then Files. */
export function customDomainMatchPatterns(domain: string): string[] {
    return [`*://${domain}/*/_wiki/*`, `*://${domain}/*/_git/*`];
}

function parseUrl(href: string): URL | null {
    try {
        return new URL(href);
    } catch {
        return null;
    }
}

/** `null` for any page that is neither a wiki nor a Repos → Files page. The first matching path segment wins. */
export function detectPageContext(href: string): PageContext | null {
    const url = parseUrl(href);
    if (!url) return null;
    for (const segment of url.pathname.split('/')) {
        const context = SEGMENT_CONTEXT[segment.toLowerCase()];
        if (context) return context;
    }
    return null;
}

/** The decoded `?path=` of a Repos → Files URL, or `null` when absent. */
export function getRepoFilePath(href: string): string | null {
    const path = parseUrl(href)?.searchParams.get('path');
    return path ? path : null;
}

export function isMarkdownPath(path?: string | null): boolean {
    return !!path && /\.(?:md|markdown)$/i.test(path);
}

function safeDecode(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

/**
 * Whether a Monaco model URI (`inmemory://model/git/<repoId>/GB<branch>/<path>`) addresses the
 * repo file `path`. Compares the decoded URI tail on a `/` boundary, so a branch name containing
 * slashes still matches and `/xREADME.md` does not match `/README.md`.
 */
export function modelUriMatchesPath(uri: string, path: string): boolean {
    if (!uri || !path) return false;
    const tail = path.startsWith('/') ? path : `/${path}`;
    return safeDecode(uri).endsWith(tail);
}
