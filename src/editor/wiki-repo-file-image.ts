/**
 * Repo-file (Repos → Files) image handling: there is no attachment upload in Files and repo-relative
 * image paths cannot be resolved in the editor (placeholder only; real resolution is deferred, DD-002).
 */

import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { NodeView, NodeViewConstructor } from 'prosemirror-view';

export const REPO_FILE_IMAGE_NOTICE = "Image upload isn't available when editing repository files.";

/** Class on the muted stand-in rendered for repo-relative images (styled in `toolbar.css`). */
export const REPO_FILE_IMAGE_PLACEHOLDER_CLASS = 'wiki-repo-file-image-placeholder';

/** Anything with a URL scheme (`https:`, `data:`, `blob:`, …) or a protocol-relative `//host` URL is not repo-relative. */
const ABSOLUTE_SRC_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * True for `./a.png`, `img/a.png`, `../a.png`, `/docs/a.png` — paths into the repository that the
 * browser cannot load from the Files page.
 */
export function isRepoRelativeImageSrc(src: string): boolean {
    const s = src.trim();
    return s !== '' && !ABSOLUTE_SRC_RE.test(s);
}

function hasImageFile(files: ArrayLike<{ type: string }> | null | undefined): boolean {
    return !!files && Array.from(files).some((f) => f.type.startsWith('image/'));
}

/**
 * Swallows pasted / dropped image files (nothing can store them in Files) and reports why through
 * `onNotice`. Text and HTML paste are left to ProseMirror.
 */
export function repoFileImageGuardPlugin(onNotice: (message: string) => void): Plugin {
    return new Plugin({
        props: {
            handlePaste(_view, event) {
                if (!hasImageFile(event.clipboardData?.files)) return false;
                event.preventDefault();
                onNotice(REPO_FILE_IMAGE_NOTICE);
                return true;
            },
            handleDrop(_view, event) {
                if (!hasImageFile((event as DragEvent).dataTransfer?.files)) return false;
                event.preventDefault();
                onNotice(REPO_FILE_IMAGE_NOTICE);
                return true;
            },
        },
    });
}

function createRepoRelativeImageView(node: PMNode): NodeView {
    const src = String(node.attrs['src'] ?? '');
    const alt = String(node.attrs['alt'] ?? '').trim();
    const dom = document.createElement('span');
    dom.className = REPO_FILE_IMAGE_PLACEHOLDER_CLASS;
    dom.title = src;
    dom.setAttribute('role', 'img');
    const label = alt || src.split(/[\\/]/).filter(Boolean).pop() || 'Image';
    dom.setAttribute('aria-label', label);
    dom.textContent = label;
    return { dom };
}

/**
 * Renders repo-relative images as a muted placeholder (alt text visible, `title` = path) instead of a
 * broken-image glyph. View-only: the document keeps the original `src`, so serialization is unchanged.
 * Absolute `http(s)` / `data:` images fall through to the default `<img>` rendering.
 */
export function repoFileImagePlaceholderPlugin(): Plugin {
    /** A falsy return makes ProseMirror fall back to the node's `toDOM` (plain `<img>`). */
    const imageView = (node: PMNode): NodeView | undefined =>
        isRepoRelativeImageSrc(String(node.attrs['src'] ?? '')) ? createRepoRelativeImageView(node) : undefined;
    return new Plugin({
        props: {
            nodeViews: { image: imageView as NodeViewConstructor },
        },
    });
}
