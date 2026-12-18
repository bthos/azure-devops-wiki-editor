// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installMonacoBridge, type MonacoLike, type MonacoTextModelLike } from '../../src/monaco-bridge';
import { createMonacoSource } from '../../src/editor-source';

const URI = 'inmemory://model/git/6f1c2b/GBmain/README.md';
const STALE = 'inmemory://model/git/6f1c2b/GBmain/discarded.md';

class FakeModel implements MonacoTextModelLike {
    pushes = 0;
    constructor(public text: string, private lang = 'markdown') {}
    getValue(): string {
        return this.text;
    }
    getValueLength(): number {
        return this.text.length;
    }
    getFullModelRange(): unknown {
        return {};
    }
    pushStackElement(): void {}
    pushEditOperations(_b: unknown[] | null, ops: Array<{ range: unknown; text: string }>): unknown {
        this.pushes++;
        this.text = ops[0].text;
        return null;
    }
    isDisposed(): boolean {
        return false;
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

function mountFilesHost(uri: string): HTMLElement {
    document.body.innerHTML = `
      <div class="page-content"><div class="bolt-card"><div class="bolt-card-content">
        <div class="repos-file-editor"><div class="monaco-editor" data-uri="${uri}"><textarea class="inputarea"></textarea></div></div>
      </div></div></div>`;
    return document.querySelector('.monaco-editor') as HTMLElement;
}

describe('Monaco source for Repos → Files', () => {
    beforeAll(() => {
        (window as unknown as { monaco: MonacoLike }).monaco = fakeMonaco;
        installMonacoBridge(window as never, document);
    });
    beforeEach(() => models.clear());

    it('uses the caller-provided container (the .bolt-card), not a wiki .we-ta-container', () => {
        models.set(URI, new FakeModel('# Hi\n'));
        const host = mountFilesHost(URI);
        const card = document.querySelector('.bolt-card') as HTMLElement;
        const source = createMonacoSource(host, document, { container: card, strict: true })!;
        expect(source.container).toBe(card);
        expect(source.getValue()).toBe('# Hi\n');
    });

    it('strict: never falls back to the only markdown model when the host model is gone', () => {
        // A discarded buffer's model lingers after ADO's Leave; it must not be mistaken for the new file.
        models.set(STALE, new FakeModel('# stale buffer\n'));
        const host = mountFilesHost(URI);
        const card = document.querySelector('.bolt-card') as HTMLElement;
        expect(createMonacoSource(host, document, { container: card, strict: true })).toBeNull();
    });

    it('non-strict wiki behaviour is unchanged: still falls back to the single markdown model', () => {
        models.set(STALE, new FakeModel('# only\n'));
        const host = mountFilesHost(URI);
        expect(createMonacoSource(host)!.getValue()).toBe('# only\n');
    });

    it('strict: resolves by data-uri among several markdown models', () => {
        models.set(STALE, new FakeModel('# stale\n'));
        models.set(URI, new FakeModel('# real\n'));
        const host = mountFilesHost(URI);
        const card = document.querySelector('.bolt-card') as HTMLElement;
        const source = createMonacoSource(host, document, { container: card, strict: true })!;
        expect(source.getValue()).toBe('# real\n');
    });

    it('strict: writes go to the host model only, and an identical write is a no-op (AC2, AC9)', () => {
        const real = new FakeModel('# real\n');
        const stale = new FakeModel('# stale\n');
        models.set(STALE, stale);
        models.set(URI, real);
        const host = mountFilesHost(URI);
        const card = document.querySelector('.bolt-card') as HTMLElement;
        const source = createMonacoSource(host, document, { container: card, strict: true })!;
        source.setValue('# real\n');
        expect(real.pushes).toBe(0);
        source.setValue('# edited\n');
        expect(real.text).toBe('# edited\n');
        expect(real.pushes).toBe(1);
        expect(stale.pushes).toBe(0);
        expect(stale.text).toBe('# stale\n');
    });
});
