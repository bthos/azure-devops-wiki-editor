// @vitest-environment happy-dom
import { describe, expect, it, beforeAll, beforeEach } from 'vitest';
import { installMonacoBridge, type MonacoLike, type MonacoTextModelLike } from '../../src/monaco-bridge';
import {
    createMonacoSource,
    createTextareaSource,
    findMonacoHost,
    isMonacoBridgeReady,
    isMonacoTextarea,
} from '../../src/editor-source';

const URI = 'inmemory://model/wiki/page.md';

class FakeModel implements MonacoTextModelLike {
    pushes = 0;
    constructor(public text: string, private lang = 'markdown', public disposed = false) {}
    getValue(eol?: number): string {
        return eol === 1 ? this.text.replace(/\r\n/g, '\n') : this.text;
    }
    getValueLength(): number {
        return this.text.length;
    }
    getFullModelRange(): unknown {
        return { all: true };
    }
    pushStackElement(): void {}
    pushEditOperations(_before: unknown[] | null, ops: Array<{ range: unknown; text: string }>): unknown {
        this.pushes++;
        this.text = ops[0].text;
        return null;
    }
    isDisposed(): boolean {
        return this.disposed;
    }
    getLanguageId(): string {
        return this.lang;
    }
}

const models = new Map<string, FakeModel>();
const fakeMonaco: MonacoLike = {
    editor: {
        getModel: (uri) => models.get(uri as string) ?? null,
        getModels: () => Array.from(models.values()),
        EndOfLinePreference: { LF: 1 },
    },
    Uri: { parse: (v: string) => v },
};

const alwaysVisible = (): boolean => true;

function mountMonacoHost(uri: string | null): HTMLElement {
    document.body.innerHTML = `
        <div class="wiki-editor"><div class="we-ta-container">
            <div class="monaco-editor"><textarea class="inputarea">line 3\nline 4</textarea></div>
        </div></div>`;
    const host = document.querySelector('.monaco-editor') as HTMLElement;
    if (uri) host.setAttribute('data-uri', uri);
    return host;
}

describe('Monaco bridge (Modern Wiki editor)', () => {
    beforeAll(() => {
        (window as unknown as { monaco: MonacoLike }).monaco = fakeMonaco;
        installMonacoBridge(window as never, document);
    });

    beforeEach(() => {
        models.clear();
    });

    it('marks the document when installed', () => {
        expect(isMonacoBridgeReady()).toBe(true);
    });

    it('reads the full model text, not the inputarea fragment', () => {
        const full = Array.from({ length: 200 }, (_, i) => `| row ${i} |`).join('\n');
        models.set(URI, new FakeModel(full));
        const host = mountMonacoHost(URI);

        const source = createMonacoSource(host);
        expect(source).not.toBeNull();
        expect(source!.kind).toBe('monaco');
        expect(source!.getValue()).toBe(full);
        expect(source!.container.classList.contains('we-ta-container')).toBe(true);
    });

    it('returns LF line endings for a CRLF model', () => {
        models.set(URI, new FakeModel('a\r\nb\r\n'));
        const source = createMonacoSource(mountMonacoHost(URI));
        expect(source!.getValue()).toBe('a\nb\n');
    });

    it('writes through an edit operation and skips no-op writes', () => {
        const model = new FakeModel('# Title\n');
        models.set(URI, model);
        const source = createMonacoSource(mountMonacoHost(URI))!;

        source.setValue('# Title\n');
        expect(model.pushes).toBe(0);

        source.setValue('# Title\n\nNew text\n');
        expect(model.pushes).toBe(1);
        expect(model.text).toBe('# Title\n\nNew text\n');
    });

    it('falls back to the only markdown model when the host has no data-uri', () => {
        models.set('other', new FakeModel('x', 'csharp'));
        models.set(URI, new FakeModel('# Only markdown\n', 'wiki-markdown'));
        const source = createMonacoSource(mountMonacoHost(null));
        expect(source!.getValue()).toBe('# Only markdown\n');
    });

    it('refuses to guess between several markdown models', () => {
        models.set('a.md', new FakeModel('# A\n'));
        models.set('b.md', new FakeModel('# B\n'));
        expect(createMonacoSource(mountMonacoHost(null))).toBeNull();
    });

    it('returns null when the model is gone', () => {
        models.set(URI, new FakeModel('# Gone\n', 'markdown', true));
        expect(createMonacoSource(mountMonacoHost(URI))).toBeNull();
    });

    it('treats Monaco inputarea as not the classic textarea', () => {
        mountMonacoHost(URI);
        const inputarea = document.querySelector('textarea.inputarea') as HTMLTextAreaElement;
        expect(isMonacoTextarea(inputarea)).toBe(true);
        expect(findMonacoHost(document, alwaysVisible)?.getAttribute('data-uri')).toBe(URI);
    });

    it('keeps the classic textarea path unchanged', () => {
        document.body.innerHTML = '<div class="we-ta-container"><textarea># Classic</textarea></div>';
        const textarea = document.querySelector('textarea') as HTMLTextAreaElement;
        let inputs = 0;
        textarea.addEventListener('input', () => inputs++);

        const source = createTextareaSource(textarea);
        expect(isMonacoTextarea(textarea)).toBe(false);
        expect(source.getValue()).toBe('# Classic');
        source.setValue('# Changed');
        expect(textarea.value).toBe('# Changed');
        expect(inputs).toBe(1);
    });
});
