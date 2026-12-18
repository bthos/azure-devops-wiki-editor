// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DOMParser as PMDOMParser } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import { createWikiMarkdownParser } from '../../src/editor/wiki-markdown-parser';
import { wikiSchema } from '../../src/editor/wiki-schema';
import { wikiMarkdownSerializer } from '../../src/editor/wiki-markdown-serializer';

const contexts = [
    ['wiki', createWikiMarkdownParser()],
    ['repo-file', createWikiMarkdownParser({ context: 'repo-file' })],
] as const;

describe.each(contexts)('hard-wrapped source lines survive a parse → serialize round trip (%s)', (_name, parser) => {
    const roundTrip = (md: string): string => wikiMarkdownSerializer.serialize(parser.parse(md, {}));

    it('keeps the line breaks of a wrapped paragraph', () => {
        const md = 'The quick brown fox jumps over\nthe lazy dog and keeps on\nrunning until night.\n\nSecond paragraph\nalso wrapped.';
        expect(roundTrip(md)).toBe(md);
    });

    it('a one-character edit changes only that line', () => {
        const md = 'first line of text\nsecond line of text\nthird line of text';
        const doc = parser.parse(md, {});
        const endOfFirstLine = 1 + 'first line of text'.length;
        const edited = new Transform(doc).insert(endOfFirstLine, doc.type.schema.text('X')).doc;
        expect(wikiMarkdownSerializer.serialize(edited)).toBe(md.replace('first line of text', 'first line of textX'));
    });

    it('does not escape a wrapped line that merely starts with a markdown-looking character', () => {
        const md = 'run the tool with\n--force to overwrite and\n-x to skip, then\n1986. was a good year';
        expect(roundTrip(md)).toBe(md);
    });

    it('keeps wraps inside list items, block quotes and emphasis', () => {
        const md = '- item one that is\n  wrapped here\n- item two\n\n> quoted text that\n> is wrapped\n\nsome **bold text that\nspans lines** done';
        expect(roundTrip(md)).toBe(md);
    });

    it('keeps a wrapped link text and plain text after a hard break on their own lines', () => {
        const md = 'see [the docs\nfor details](https://example.com/a) now';
        expect(roundTrip(md)).toBe(md);
    });

    it('does not let a line break end a heading or a table cell', () => {
        expect(roundTrip('Title part one\npart two\n=======')).toBe('# Title part one part two');
        const table = '| a | b |\n| --- | --- |\n| c | d |\n';
        expect(roundTrip(table)).toBe(table);
    });
});

describe('line breaks in the editor DOM', () => {
    const parser = PMDOMParser.fromSchema(wikiSchema);
    const html = (markup: string): HTMLElement => {
        const el = document.createElement('div');
        el.innerHTML = markup;
        return el;
    };

    it('are read back from a paragraph the user is typing in (ProseMirror re-parses the edited block)', () => {
        const para = parser.parse(html('<p>one\ntwo</p>')).firstChild!;
        const reread = parser.parse(html('one\ntwoX'), {
            topNode: para,
            preserveWhitespace: para.type.whitespace === 'pre' ? 'full' : true,
        });
        expect(reread.textContent).toBe('one\ntwoX');
    });

    it('are collapsed in pasted HTML, so a page\'s source wrapping does not become hard wraps', () => {
        const slice = parser.parseSlice(html('<p>one\n   two</p>'));
        expect(slice.content.textBetween(0, slice.content.size)).toBe('one two');
    });
});
