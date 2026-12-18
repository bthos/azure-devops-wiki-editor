import type MarkdownIt from 'markdown-it';

/** markdown-it `StateBlock` (types vary by version). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StateBlock = any;

/** Token type of a block kept as plain paragraph text; mapped to a `paragraph` in {@link ./wiki-markdown-parser.ts}. */
export const REPO_FILE_LITERAL_TOKEN = 'ado_literal_paragraph';

/**
 * Emit lines `[startLine, endLine)` as one **literal** paragraph token: raw source text, no inline parsing.
 * The first and last line (the delimiters) are trimmed; body lines keep their indentation relative to the
 * enclosing container. Returned text keeps `\n` between lines so the block re-serializes line for line.
 */
function pushLiteralParagraph(state: StateBlock, startLine: number, endLine: number): void {
    const lines: string[] = state.getLines(startLine, endLine, state.blkIndent, false).split('\n');
    lines[0] = lines[0].trim();
    lines[lines.length - 1] = lines[lines.length - 1].trim();
    const token = state.push(REPO_FILE_LITERAL_TOKEN, 'p', 0);
    token.block = true;
    token.content = lines.join('\n');
    token.map = [startLine, endLine];
    state.line = endLine;
}

function lineTrimmed(state: StateBlock, line: number): string {
    return state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trim();
}

/** Standalone `[[_TOSP_]]` line. Plain parsing would turn `_TOSP_` into emphasis, which `postprocessAdoMarkers` cannot restore. */
function literalTospBlock(state: StateBlock, startLine: number, _endLine: number, silent: boolean): boolean {
    if (lineTrimmed(state, startLine) !== '[[_TOSP_]]') return false;
    if (silent) return true;
    pushLiteralParagraph(state, startLine, startLine + 1);
    return true;
}

/** Same extent rules as the wiki's delimited blocks: opener line, body, closer line; an unterminated opener is not a block. */
function literalDelimitedBlock(isOpener: (line: string) => boolean, closer: string) {
    return function literalBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
        if (!isOpener(lineTrimmed(state, startLine))) return false;
        if (silent) return true;
        for (let next = startLine + 1; next < endLine; next++) {
            if (lineTrimmed(state, next) === closer) {
                pushLiteralParagraph(state, startLine, next + 1);
                return true;
            }
        }
        return false;
    };
}

const literalVideoContainerBlock = literalDelimitedBlock((line) => /^::: video\s*$/i.test(line), ':::');
const literalDisplayMathBlock = literalDelimitedBlock((line) => line === '$$', '$$');

/**
 * Files (`repo-file`) context: Repos → Files Preview does not render `[[_TOSP_]]`, `::: video` or `$$` blocks, so they
 * stay literal text. A plain "rule not registered" would not do — `[[_TOSP_]]` would become emphasis, an
 * `<iframe>` body would be sanitized away, and hard-wrapped lines would be merged into one.
 * Rule slots mirror the wiki rules they replace (`ado_wiki_markers`, `ado_video_container`, `wiki_math_block_dollar`).
 */
export function wikiRepoFileLiteralBlocksMarkdownIt(md: MarkdownIt): void {
    md.block.ruler.before('paragraph', 'repo_file_literal_tosp', literalTospBlock);
    md.block.ruler.before('fence', 'repo_file_literal_video', literalVideoContainerBlock);
    md.block.ruler.before('paragraph', 'repo_file_literal_math', literalDisplayMathBlock);
}
