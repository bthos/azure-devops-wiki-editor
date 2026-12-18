// Azure DevOps Wiki Editor - Monaco bridge (runs in the page's MAIN world).
//
// With the "Modern Wiki editor" preview feature on, ADO edits wiki pages in Monaco instead of a
// plain <textarea>. Monaco keeps the document in a text model. Its hidden `textarea.inputarea`
// only mirrors a screen-reader page of about 10 lines around the cursor, so reading or writing
// that textarea sees a fragment of the page. The model is reachable only through `window.monaco`,
// which the isolated content script cannot see; this script answers its requests instead.

import {
    MONACO_BRIDGE_READY_ATTR,
    MONACO_BRIDGE_REQUEST,
    MONACO_BRIDGE_RESPONSE,
    type MonacoBridgeRequest,
    type MonacoBridgeResponse,
} from './monaco/bridge-protocol';

/** The subset of the Monaco API this bridge uses (ADO ships an older Monaco without `getEditors`). */
export interface MonacoTextModelLike {
    getValue(eol?: number): string;
    getValueLength(): number;
    getFullModelRange(): unknown;
    pushStackElement(): void;
    pushEditOperations(
        beforeCursorState: unknown[] | null,
        editOperations: Array<{ range: unknown; text: string }>,
        cursorStateComputer: () => null,
    ): unknown;
    isDisposed(): boolean;
    getLanguageId?(): string;
    getModeId?(): string;
}

export interface MonacoLike {
    editor: {
        getModel(uri: unknown): MonacoTextModelLike | null;
        getModels(): MonacoTextModelLike[];
        EndOfLinePreference?: { LF: number };
    };
    Uri: { parse(value: string): unknown };
}

type BridgeWindow = Window & { monaco?: MonacoLike; __adoWikiEditorMonacoBridge?: boolean };

function languageOf(model: MonacoTextModelLike): string {
    if (typeof model.getLanguageId === 'function') return model.getLanguageId();
    if (typeof model.getModeId === 'function') return model.getModeId();
    return '';
}

/**
 * Resolves the editor's text model: by the `data-uri` Monaco stamps on its `.monaco-editor` node,
 * else (unless `strict`) the only live markdown model on the page (ADO's wiki model uses the
 * `wiki-markdown` language id). Never guesses between several candidates.
 */
export function resolveModel(monaco: MonacoLike, uri: string, options: { strict?: boolean } = {}): MonacoTextModelLike | null {
    if (uri) {
        try {
            const model = monaco.editor.getModel(monaco.Uri.parse(uri));
            if (model && !model.isDisposed()) return model;
        } catch {
            // fall through: to the markdown-model fallback (non-strict) or null (strict)
        }
    }
    if (options.strict) return null;
    const markdownModels = monaco.editor
        .getModels()
        .filter((m) => !m.isDisposed() && /markdown/i.test(languageOf(m)));
    return markdownModels.length === 1 ? markdownModels[0] : null;
}

export function handleBridgeRequest(monaco: MonacoLike | undefined, req: MonacoBridgeRequest): MonacoBridgeResponse {
    if (!monaco || !monaco.editor || !monaco.Uri) {
        return { id: req.id, ok: false, error: 'window.monaco is not available' };
    }
    const model = resolveModel(monaco, req.uri, { strict: req.strict === true });
    if (!model) {
        return { id: req.id, ok: false, error: `no Monaco model for ${req.uri || '(no uri)'}` };
    }
    const lf = monaco.editor.EndOfLinePreference?.LF ?? 1;

    switch (req.op) {
        case 'probe':
            return { id: req.id, ok: true, length: model.getValueLength() };
        case 'get':
            return { id: req.id, ok: true, value: model.getValue(lf) };
        case 'set': {
            const value = req.value ?? '';
            if (model.getValue(lf) === value) {
                return { id: req.id, ok: true, changed: false };
            }
            // An edit operation (not model.setValue) keeps Monaco's undo history and fires the
            // same content-change events as typing, so ADO marks the page dirty and saves it.
            model.pushStackElement();
            model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
            model.pushStackElement();
            return { id: req.id, ok: true, changed: true };
        }
        default:
            return { id: req.id, ok: false, error: `unknown op ${String((req as { op?: unknown }).op)}` };
    }
}

export function installMonacoBridge(win: BridgeWindow, doc: Document): void {
    if (win.__adoWikiEditorMonacoBridge) return;
    win.__adoWikiEditorMonacoBridge = true;

    doc.addEventListener(MONACO_BRIDGE_REQUEST, (event) => {
        const detail = (event as CustomEvent).detail;
        if (typeof detail !== 'string') return;

        let req: MonacoBridgeRequest;
        try {
            req = JSON.parse(detail) as MonacoBridgeRequest;
        } catch {
            return;
        }
        if (!req || typeof req.id !== 'string') return;

        let res: MonacoBridgeResponse;
        try {
            res = handleBridgeRequest(win.monaco, req);
        } catch (error) {
            res = { id: req.id, ok: false, error: error instanceof Error ? error.message : String(error) };
        }
        doc.dispatchEvent(new CustomEvent(MONACO_BRIDGE_RESPONSE, { detail: JSON.stringify(res) }));
    });

    doc.documentElement.setAttribute(MONACO_BRIDGE_READY_ATTR, '1');
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    installMonacoBridge(window as BridgeWindow, document);
}
