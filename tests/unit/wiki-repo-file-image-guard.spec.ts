import { describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'prosemirror-state';
import {
    isRepoRelativeImageSrc,
    REPO_FILE_IMAGE_NOTICE,
    repoFileImageGuardPlugin,
} from '../../src/editor/wiki-repo-file-image';

type Handler = (view: unknown, event: unknown, ...rest: unknown[]) => boolean;
const handlers = (p: Plugin): { paste: Handler; drop: Handler } => ({
    paste: p.props.handlePaste as unknown as Handler,
    drop: p.props.handleDrop as unknown as Handler,
});
const file = (type: string): { type: string } => ({ type });

describe('repoFileImageGuardPlugin (no upload service in Files, UX §6)', () => {
    it('uses the designed copy', () => {
        expect(REPO_FILE_IMAGE_NOTICE).toBe("Image upload isn't available when editing repository files.");
    });

    it('swallows a pasted image and tells the user', () => {
        const onNotice = vi.fn();
        const { paste } = handlers(repoFileImageGuardPlugin(onNotice));
        const preventDefault = vi.fn();
        const handled = paste({}, { clipboardData: { files: [file('image/png')] }, preventDefault }, {});
        expect(handled).toBe(true);
        expect(preventDefault).toHaveBeenCalled();
        expect(onNotice).toHaveBeenCalledWith(REPO_FILE_IMAGE_NOTICE);
    });

    it('swallows a dropped image and tells the user', () => {
        const onNotice = vi.fn();
        const { drop } = handlers(repoFileImageGuardPlugin(onNotice));
        const preventDefault = vi.fn();
        const handled = drop({}, { dataTransfer: { files: [file('image/jpeg')] }, preventDefault }, {}, false);
        expect(handled).toBe(true);
        expect(preventDefault).toHaveBeenCalled();
        expect(onNotice).toHaveBeenCalledTimes(1);
    });

    it('leaves text paste (incl. HTML) to ProseMirror', () => {
        const onNotice = vi.fn();
        const { paste } = handlers(repoFileImageGuardPlugin(onNotice));
        const preventDefault = vi.fn();
        expect(paste({}, { clipboardData: { files: [] }, preventDefault }, {})).toBe(false);
        expect(paste({}, { clipboardData: null, preventDefault }, {})).toBe(false);
        expect(preventDefault).not.toHaveBeenCalled();
        expect(onNotice).not.toHaveBeenCalled();
    });

    it('ignores non-image files', () => {
        const onNotice = vi.fn();
        const { drop } = handlers(repoFileImageGuardPlugin(onNotice));
        expect(drop({}, { dataTransfer: { files: [file('application/pdf')] }, preventDefault: vi.fn() }, {}, false)).toBe(
            false,
        );
        expect(onNotice).not.toHaveBeenCalled();
    });
});

describe('isRepoRelativeImageSrc (placeholder instead of a broken glyph)', () => {
    it.each(['./img/a.png', 'img/a.png', '../a.png', '/docs/img/a.png', '/.attachments/a.png'])('%s is repo-relative', (s) => {
        expect(isRepoRelativeImageSrc(s)).toBe(true);
    });

    it.each(['https://x.test/a.png', 'http://x.test/a.png', '//cdn.test/a.png', 'data:image/png;base64,AAAA', 'blob:https://x/1', ''])(
        '%s is not',
        (s) => {
            expect(isRepoRelativeImageSrc(s)).toBe(false);
        },
    );
});
