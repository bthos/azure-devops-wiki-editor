/**
 * Where the page's markdown lives while ADO is in edit mode.
 *
 * - Classic editor: a `<textarea>` inside `.we-ta-container` holds the whole page.
 * - "Modern Wiki editor" preview feature: Monaco. The document lives in a Monaco text model that
 *   only the MAIN-world bridge (`src/monaco-bridge.ts`) can reach. Monaco's own hidden
 *   `textarea.inputarea` also sits inside `.we-ta-container`, but it holds only ~10 lines around
 *   the cursor, so it must never be treated as the classic textarea.
 * - Repos → Files: always Monaco (no textarea variant); `createMonacoSource` with `strict` and the
 *   `.bolt-card` as container.
 */

import {
    MONACO_BRIDGE_READY_ATTR,
    MONACO_BRIDGE_REQUEST,
    MONACO_BRIDGE_RESPONSE,
    type MonacoBridgeOp,
    type MonacoBridgeResponse,
} from './monaco/bridge-protocol';

export interface WikiMarkdownSource {
    readonly kind: 'textarea' | 'monaco';
    /** Native editor container that WYSIWYG mode hides and shows again. */
    readonly container: HTMLElement;
    getValue(): string;
    setValue(markdown: string): void;
    /** Called right after the native editor is shown again. */
    afterShow(): void;
}

/** True for Monaco's hidden input textarea (or any textarea inside a Monaco editor). */
export function isMonacoTextarea(textarea: Element): boolean {
    return textarea.closest('.monaco-editor') !== null;
}

function containerOf(element: HTMLElement): HTMLElement {
    return (element.closest('.we-ta-container') as HTMLElement | null) ?? element;
}

export function createTextareaSource(textarea: HTMLTextAreaElement): WikiMarkdownSource {
    return {
        kind: 'textarea',
        container: containerOf(textarea),
        getValue: () => textarea.value,
        setValue: (markdown: string) => {
            textarea.value = markdown;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.dispatchEvent(new Event('change', { bubbles: true }));
        },
        afterShow: () => {},
    };
}

let requestSeq = 0;

/**
 * Synchronous call into the MAIN-world bridge. Returns null when no bridge answered (not
 * injected yet, or a page without it).
 */
export function callMonacoBridge(
    op: MonacoBridgeOp,
    uri: string,
    value?: string,
    doc: Document = document,
    strict?: boolean,
): MonacoBridgeResponse | null {
    const id = `${Date.now().toString(36)}-${++requestSeq}`;
    let response: MonacoBridgeResponse | null = null;

    const onResponse = (event: Event): void => {
        const detail = (event as CustomEvent).detail;
        if (typeof detail !== 'string') return;
        try {
            const parsed = JSON.parse(detail) as MonacoBridgeResponse;
            if (parsed && parsed.id === id) response = parsed;
        } catch {
            // not ours
        }
    };

    doc.addEventListener(MONACO_BRIDGE_RESPONSE, onResponse);
    try {
        doc.dispatchEvent(
            new CustomEvent(MONACO_BRIDGE_REQUEST, { detail: JSON.stringify({ id, op, uri, value, strict: strict || undefined }) }),
        );
    } finally {
        doc.removeEventListener(MONACO_BRIDGE_RESPONSE, onResponse);
    }
    return response;
}

export function isMonacoBridgeReady(doc: Document = document): boolean {
    return doc.documentElement.hasAttribute(MONACO_BRIDGE_READY_ATTR);
}

/** The visible Monaco editor of the wiki edit surface, if any. */
export function findMonacoHost(root: ParentNode, isVisible: (el: HTMLElement) => boolean): HTMLElement | null {
    const scoped = root.querySelectorAll('.we-ta-container .monaco-editor[data-uri], .wiki-editor .monaco-editor[data-uri]');
    for (const el of Array.from(scoped)) {
        if (isVisible(el as HTMLElement)) return el as HTMLElement;
    }
    return null;
}

export interface MonacoSourceOptions {
    /** Native editor container hidden while WYSIWYG is on; defaults to the wiki's `.we-ta-container`. */
    container?: HTMLElement;
    /** Resolve the model strictly by the host's `data-uri` (Repos → Files); see `MonacoBridgeRequest.strict`. */
    strict?: boolean;
}

/**
 * Builds a source backed by the Monaco model of `host`. Returns null when the bridge cannot
 * resolve the model: the caller must then stay out of the way rather than fall back to the
 * partial `inputarea` text.
 */
export function createMonacoSource(
    host: HTMLElement,
    doc: Document = document,
    options: MonacoSourceOptions = {},
): WikiMarkdownSource | null {
    const uri = host.getAttribute('data-uri') ?? '';
    const { strict } = options;
    const probe = callMonacoBridge('probe', uri, undefined, doc, strict);
    if (!probe || !probe.ok) return null;

    return {
        kind: 'monaco',
        container: options.container ?? containerOf(host),
        getValue: () => {
            const res = callMonacoBridge('get', uri, undefined, doc, strict);
            if (!res || !res.ok || typeof res.value !== 'string') {
                throw new Error(`Monaco bridge could not read the page: ${res?.error ?? 'no answer'}`);
            }
            return res.value;
        },
        setValue: (markdown: string) => {
            const res = callMonacoBridge('set', uri, markdown, doc, strict);
            if (!res || !res.ok) {
                console.error('Azure DevOps Wiki Editor: Monaco bridge could not write the page:', res?.error ?? 'no answer');
            }
        },
        afterShow: () => {
            // Monaco measured itself while hidden (0x0). ADO relayouts its editor on window resize.
            // Dispatching an event never moves focus, so a keyboard toggle stays on the switch.
            window.dispatchEvent(new Event('resize'));
        },
    };
}
