import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type ContentScript = { matches: string[]; js: string[]; world?: string };
const manifest = JSON.parse(readFileSync(resolve(__dirname, '../../public/manifest.json'), 'utf8')) as {
    content_scripts: ContentScript[];
    permissions: string[];
    host_permissions: string[];
};

const WIKI = ['*://dev.azure.com/*/_wiki/*', '*://*.visualstudio.com/*/_wiki/*'];
const GIT = ['*://dev.azure.com/*/_git/*', '*://*.visualstudio.com/*/_git/*'];

describe('manifest content-script matches (AC6, AC8)', () => {
    for (const script of ['content.js', 'monaco-bridge.js']) {
        it(`${script} is injected on wiki and git pages of the built-in hosts`, () => {
            const block = manifest.content_scripts.find((c) => c.js.includes(script));
            expect(block, `content_scripts block for ${script}`).toBeDefined();
            expect(block!.matches).toEqual(expect.arrayContaining([...WIKI, ...GIT]));
        });
    }

    it('adds no install-time permission or host permission (Q7: no new warning)', () => {
        expect(manifest.permissions).toEqual(['activeTab', 'storage', 'scripting', 'webNavigation']);
        expect(manifest.host_permissions).toEqual([
            '*://dev.azure.com/*',
            '*://*.visualstudio.com/*',
            'https://vssps.dev.azure.com/*',
            'https://vssps.visualstudio.com/*',
        ]);
    });
});
