/**
 * Wire format between the isolated-world content script and the MAIN-world Monaco bridge
 * (`src/monaco-bridge.ts`).
 *
 * Content scripts cannot see page globals such as `window.monaco`, but both worlds share the DOM.
 * Events dispatched on `document` reach listeners of both worlds synchronously, so a request can be
 * answered before `dispatchEvent` returns. Payloads are JSON strings: object `detail` values do not
 * cross worlds, strings do.
 */

export const MONACO_BRIDGE_REQUEST = 'ado-wiki-editor:monaco-request';
export const MONACO_BRIDGE_RESPONSE = 'ado-wiki-editor:monaco-response';

/** Set on `<html>` by the bridge once its listener is installed. */
export const MONACO_BRIDGE_READY_ATTR = 'data-ado-wiki-editor-monaco-bridge';

export type MonacoBridgeOp = 'probe' | 'get' | 'set';

export interface MonacoBridgeRequest {
    id: string;
    op: MonacoBridgeOp;
    /** `data-uri` of the `.monaco-editor` node; the bridge resolves it to a text model. */
    uri: string;
    /** New full document text for `set`. */
    value?: string;
    /**
     * Resolve the model by `uri` only; never fall back to "the single markdown model". Repos → Files
     * needs this: discarded buffers keep stale models alive, so a fallback could pick the wrong file.
     */
    strict?: boolean;
}

export interface MonacoBridgeResponse {
    id: string;
    ok: boolean;
    /** Full document text (`get`), always with `\n` line endings. */
    value?: string;
    /** Document length in characters (`probe`). */
    length?: number;
    /** `set`: false when the model already held this exact text (nothing was pushed). */
    changed?: boolean;
    error?: string;
}
