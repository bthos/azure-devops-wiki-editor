import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { createWikiMarkdownParser } from '../../src/editor/wiki-markdown-parser';
import { wikiMarkdownSerializer } from '../../src/editor/wiki-markdown-serializer';
import { postprocessAdoMarkers, preprocessMentions } from '../../src/utils/wiki-markers';

const files = createWikiMarkdownParser({ context: 'repo-file' });
const wiki = createWikiMarkdownParser();

function nodeNames(doc: PMNode): Set<string> {
    const names = new Set<string>();
    doc.descendants((n) => {
        names.add(n.type.name);
        n.marks.forEach((m) => names.add(`mark:${m.type.name}`));
        return true;
    });
    return names;
}

/** Same pipeline as src/main.ts uses before parsing / after serializing. */
const roundTrip = (md: string, parser = files): string =>
    postprocessAdoMarkers(wikiMarkdownSerializer.serialize(parser.parse(preprocessMentions(md), {})));

describe('repo-file markdown context (AC11: render only what Files Preview renders)', () => {
    it('keeps [[_TOSP_]] literal instead of a sub-pages widget, and does not lose it', () => {
        const doc = files.parse('Intro\n\n[[_TOSP_]]\n', {});
        expect(nodeNames(doc).has('ado_tosp')).toBe(false);
        expect(doc.textContent).toContain('[[_TOSP_]]');
        expect(roundTrip('Intro\n\n[[_TOSP_]]\n')).toContain('[[_TOSP_]]');
    });

    it('keeps ::: video literal instead of a video widget, and does not lose its content', () => {
        const md = '::: video\nhttps://www.youtube.com/embed/abc123\n:::\n';
        const doc = files.parse(md, {});
        expect(nodeNames(doc).has('ado_video_block')).toBe(false);
        expect(doc.textContent).toContain('video');
        expect(doc.textContent).toContain('https://www.youtube.com/embed/abc123');
        expect(roundTrip(md)).toContain('https://www.youtube.com/embed/abc123');
    });

    it('keeps $$…$$ literal instead of a display-math block, and does not lose the TeX', () => {
        const md = '$$\nx^2 + y^2\n$$\n';
        const doc = files.parse(md, {});
        expect(nodeNames(doc).has('wiki_math_block')).toBe(false);
        expect(doc.textContent).toContain('x^2 + y^2');
        const out = roundTrip(md);
        expect(out).toContain('x^2 + y^2');
        expect(out).toContain('$$');
    });

    it('keeps @<GUID> mentions literal (no resolution in Files) and restores the exact marker', () => {
        const md = 'Ping @<6f1c2b34-0000-4000-8000-000000000001> please.\n';
        const doc = files.parse(preprocessMentions(md), {});
        expect(nodeNames(doc).has('mark:userMention')).toBe(false);
        expect(roundTrip(md)).toContain('@<6f1c2b34-0000-4000-8000-000000000001>');
    });

    it('still parses everything Files Preview renders', () => {
        const names = nodeNames(
            files.parse(
                [
                    '[[_TOC_]]',
                    '',
                    '::: mermaid',
                    'graph TD; A-->B',
                    ':::',
                    '',
                    'See #12345 now.',
                    '',
                    '- [x] done',
                    '',
                    '| a | b |',
                    '|---|---|',
                    '| 1 | 2 |',
                    '',
                    '<b>html</b> inline',
                ].join('\n'),
                {},
            ),
        );
        expect(names.has('ado_toc')).toBe(true);
        expect(names.has('code_block')).toBe(true);
        expect(names.has('mark:wikiWorkItem')).toBe(true);
        expect(names.has('table')).toBe(true);
        expect(names.has('ado_html_inline')).toBe(true);
    });

    it('keeps the text of syntax Files cannot render ([TOC], footnotes, ==mark==, alerts); markup may be re-escaped or reflowed (DD-004)', () => {
        const md = '[TOC]\n\nText[^1]\n\n[^1]: note\n\n==marked==\n\n> [!NOTE]\n> hi\n';
        const out = roundTrip(md);
        for (const needle of ['TOC', '[^1]', 'note', '==marked==', '[!NOTE]', 'hi']) {
            expect(out.replace(/\\/g, '')).toContain(needle);
        }
    });
});

describe('wiki context is the unchanged default (AC8)', () => {
    it.each([undefined, { context: 'wiki' as const }])('parses wiki-only syntax into widgets (%o)', (opts) => {
        const parser = opts ? createWikiMarkdownParser(opts) : wiki;
        const names = nodeNames(
            parser.parse(
                '[[_TOSP_]]\n\n::: video\nhttps://www.youtube.com/embed/abc123\n:::\n\n$$\nx\n$$\n\n@‹Jane Doe›\n',
                {},
            ),
        );
        expect(names.has('ado_tosp')).toBe(true);
        expect(names.has('ado_video_block')).toBe(true);
        expect(names.has('wiki_math_block')).toBe(true);
        expect(names.has('mark:userMention')).toBe(true);
    });
});
