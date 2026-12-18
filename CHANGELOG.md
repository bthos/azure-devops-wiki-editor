# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.1.7] - 2026-12-18

### Added

- **Edit Markdown in Repos → Files:** the Markdown ⇄ WYSIWYG switch now also appears when editing a `.md` / `.markdown` file in Azure DevOps **Repos → Files** (`_git/` pages), not only in wikis. The extension never commits: it writes back to Azure DevOps' own editor model, so ADO's **Commit**, **Cancel** / **Revert**, **Preview** and **Highlight changes** keep working, and merely switching modes never marks the file as changed (`src/repo-file-surface.ts`, `src/utils/page-context.ts`, `src/utils/debounced-writer.ts`, `src/monaco-bridge.ts`).
- **Files-aware editor context:** wiki-only syntax (`[[_TOSP_]]`, `::: video`, `$$` math, `@<GUID>` mentions) stays literal text in Files; the wiki-only toolbar buttons (image, mention, `[[_TOSP_]]`, video, display math) are removed there; pasting or dropping an image is blocked with a notice (`wiki-toolbar-context.ts`, `wiki-markdown-repo-file-literal-it.ts`, `wiki-repo-file-image.ts`).
- **`_git` page support:** match patterns for `dev.azure.com`, `*.visualstudio.com` and custom domains now include `_git/`; older custom-domain registrations are updated on startup (`manifest.json`, `background.ts`, popup).

### Fixed

- **Blank editor on work-item links and attachment names with parentheses:** a link such as `[#123](url)` no longer throws while parsing (which left the WYSIWYG document blank), and images whose attachment name contains parentheses, e.g. `Network View v0.1 (4).png`, now resolve instead of rendering broken (`wiki-markdown-work-item-it.ts`, `attachment-service.ts`). Refs [#28](https://github.com/bthos/azure-devops-wiki-editor/issues/28).
- **Hard-wrapped paragraphs are no longer rewritten:** line breaks inside a paragraph are kept, so editing one word in a file wrapped at a fixed width changes only that line instead of the whole paragraph. A wrapped line that starts with `-`, `*`, `>` or `1.` is no longer given a backslash (`wiki-markdown-parser.ts`, `wiki-markdown-serializer.ts`). This applies to wikis as well as Files. Headings and table cells stay single-line.
- **Only the switch toggles the mode:** the "Markdown" and "WYSIWYG" labels are plain text and no longer clickable or hover-highlighted; the switch itself is the only control (`mode-toggle.ts`, `custom-styles.css`).

### Notes

- After a real edit in Files, the Markdown is re-serialised, so the file can differ from how it was written: the final newline is removed, footnote definitions, reference links and multi-line `> [!NOTE]` alerts are rewritten, table column alignment is dropped and separator rows become `| --- |`, a blank line is added after a heading that is directly followed by text, and alternative syntax is normalised (setext headings, `*` bullets, `__bold__`, `1)` lists, `~~~` fences). See the README's "Normalisation notes".

## [3.1.5] - 2026-12-17

### Added

- **Live demo:** the WYSIWYG editor now runs in the browser at <https://bthos.github.io/azure-devops-wiki-editor/> — `playground.html` is built and deployed to GitHub Pages on every push to `main` (`.github/workflows/pages.yml`).
- **WYSIWYG ⇄ Markdown toggle switch:** flip between the WYSIWYG editor and the native Azure DevOps Markdown editor in place, without leaving the page (`createModeToggle` / `enableWysiwygMode` / `disableWysiwygMode` in `src/main.ts`). Toggle-switch position (left/right) is configurable from the popup.
- **Popup settings:** toggle-switch **position** (left/right) and **Custom Domains** management for on-premises Azure DevOps Server, plus dark-mode-aware popup styling that follows the browser's `prefers-color-scheme` (`public/popup.html`, `public/popup.js`).
- **Azure DevOps theme integration:** the editor follows the active ADO theme (Light, Dark, High Contrast Dark/Light) via `isDarkTheme()` and `WIKI_EDITOR_DARK_CLASS` applied at mount.
- **Manual editor theme override:** popup setting **Editor theme** (Auto / Light / Dark) lets the WYSIWYG editor be forced to light or dark regardless of the ADO page theme, stored as `editorTheme` in `chrome.storage.sync` and read in `getEditorThemePreference()` (`src/main.ts`). Both this and the toggle-switch **position** setting apply live via a `chrome.storage.onChanged` listener — no page refresh needed. When set to Light or Dark, the override is stamped as `data-wiki-editor-theme` on the `.wiki-editor` container (`setEditorDarkThemeClass`) so chrome outside the editor root, e.g. the WYSIWYG/Markdown toggle bar, follows the override too instead of only tracking ADO's own `body[data-theme]`; in Auto the attribute is omitted so High Contrast themes keep working.
- **Table toolbar:** grid picker to insert tables by dimension, plus add/delete row & column and delete-table commands, and HTML-block insertion (`wiki-table-commands.ts`, `wiki-pm-toolbar-html.ts`).
- **Work item refs (`#12345`):** markdown-it recognizes Azure DevOps-style references (≥2 digits, not URL fragments / hex-style tails). ProseMirror mark `wikiWorkItem` renders as chip (`.ado-work-item-ref`); saved markdown stays plain `#12345`. Link to `_workitems/edit/{id}` when the page URL is an ADO wiki (`buildAdoWorkItemEditHref` in `ado-wiki-api.ts`). Tests: `wiki-work-item-markdown.spec.ts`, `wiki-work-item-match.ts`.
- **Video embeds (ADO `::: video` … `:::`):** HTTPS-only URLs, max length 2048, no credentials in the URL. ProseMirror atom `ado_video_block` with widget (`wiki-video-widget-plugin.ts`); direct `https` links to `.mp4` / `.webm` / `.ogg` get a native `<video controls>` preview when the host allows it (otherwise placeholder + **Open** link). Parse/serialize round-trip via `wiki-markdown-video-container-it.ts`, `wiki-markdown-parser.ts`, `wiki-markdown-serializer.ts`; toolbar inserts a sample HTTPS MP4 (`insertWikiVideoBlock`). Tests: `wiki-video-url.spec.ts`, `wiki-video-markdown.spec.ts`.
- **Toolbar:** buttons **Mermaid**, **f(x)** (inline math), and **∫** (display math) next to Code block; wired in `wiki-pm-toolbar-html.ts` / `wiki-toolbar.ts` with `insertWikiMermaidBlock`, `insertWikiMathInline`, `insertWikiMathDisplayBlock` in `wiki-insert-markers.ts`.
- **Math inline (ADO):** parse + serialize **`$x+y$`** (same-line; skip digit-only “price” spans); legacy `\(` … `\)` still parses and saves as `$…$` (`wiki-markdown-math-it.ts`, `wiki-markdown-serializer.ts`).
- **Mermaid diagrams:** Azure DevOps **`::: mermaid` … `:::`** container parsed via `wiki-markdown-mermaid-container-it.ts`; markdown still maps to `code_block` + widget. **Serialize** emits the ADO container; fenced `` ```mermaid `` still **parses** and is normalized on save. `wiki-mermaid-render.ts`, `wiki-mermaid-code-block-widget.ts`. Tests: `tests/unit/wiki-mermaid-markdown.spec.ts`. **Bundle:** `content.js` grows substantially (~+6 MB dev IIFE) because Mermaid is included in the content script.
- **Wiki math (KaTeX):** safe delimiters `\(...\)`, `$$…$$`, and `\[…\]` (single-`$` inline math is handled by the separate **Math inline** rule above). `markdown-it` rules, `wiki_math_*` schema atoms, serializer normalizes display to `$$` blocks, node views + `trust: false` rendering. KaTeX CSS/fonts copied to `dist/katex/` at build; manifest loads `katex/katex.min.css`. Tests: `tests/unit/wiki-math-markdown.spec.ts`.
- **Readonly code-block syntax highlighting** in the wiki code widget (`wiki-code-highlight.ts`, highlight.js with ten bundled grammars + aliases). Unknown languages and very large snippets fall back to plain text; dark theme token colors in `ado-theme.css`. Tests: `tests/unit/wiki-code-highlight.spec.ts`.
- **Editor history (Option C):** `wiki-editor-history-config.ts` tunes `prosemirror-history` (`depth`, `newGroupDelay`). Multi-file attachment uploads dispatch as **one** undo step via `closeHistory` + batched steps in `wiki-attachment-upload.ts`. Tests: `tests/unit/wiki-editor-history.spec.ts`.

### Changed

- **Major editor rewrite (#20):** the extension now ships a hand-rolled **ProseMirror + markdown-it** WYSIWYG editor bundled with **esbuild**. The previous editor and its `webpack` build were removed; tests moved to **Vitest**. This is the foundation for the toggle, table, math, Mermaid, video, work-item, and theming features above.
- **Line breaks as `<br>`:** hard breaks serialize as `<br>` instead of `\\` + newline (which split pipe-table rows), multiple paragraphs in a table cell are joined with `<br>`, and `<br>` / `<br/>` in markdown parses back to a hard break (`wiki-markdown-serializer.ts`, `wiki-table-serialize.ts`, `wiki-markdown-parser.ts`).

### Fixed

- **Modern Wiki editor (Monaco) support (#29):** with the Azure DevOps "Modern Wiki editor" preview feature on, the wiki page is edited in Monaco and `.we-ta-container textarea` matched Monaco's hidden `textarea.inputarea` (only ~10 lines around the cursor). WYSIWYG used to open just that fragment, and edits never reached the page, so **Save** stayed disabled. A new MAIN-world content script (`monaco-bridge.js`, `src/editor-source.ts`) now reads the full text model behind the visible `.monaco-editor[data-uri]` and writes it back with `pushEditOperations`, so Azure DevOps sees a normal edit. It talks to the isolated content script through synchronous DOM `CustomEvent`s, is injected on SPA navigation, and is registered for custom domains. If the model cannot be reached, the toggle is not added instead of opening a fragment. The classic textarea path is unchanged. Tests: `tests/unit/monaco-bridge.spec.ts`.

  Thanks to [@mario-galvan-dev](https://github.com/mario-galvan-dev) for diagnosing the problem and contributing the fix in [#29](https://github.com/bthos/azure-devops-wiki-editor/pull/29).

## [3.1.0] - 2026-04-21

### Added

- **ProseMirror toolbar — text & highlight colors**  
  - One **Text & highlight colors** dropdown with two native `<input type="color">` controls (foreground + background).  
  - Applies the `wikiStyle` mark (`src/editor/wiki-schema.ts`): serializes to raw wiki HTML `<span style="color:…;background-color:…">` and round-trips through `markdown-it` `html_inline` without using `ado_html_inline` atoms.  
  - Reset actions: clear text color, clear highlight, reset both (`applyWikiStyle` in `src/editor/wiki-insert-markers.ts`).  
- **Contributor doc:** [`docs/wiki-editor.md`](docs/wiki-editor.md) — DOM contract (`wiki-editor-root`, …), `wikiStyle` behavior, file map.
- **Unit tests** for wiki markdown, tables, task lists, heading anchors, hosts, mention service, and related helpers (`tests/unit/wiki-*.spec.ts`, …).

### Changed

- **ADO wiki API, mention service, syntax glue** — updates aligned with the ProseMirror path and attachment flows (see git history for detail).

## [3.0.1] - 2026-04-19

### Fixed

- **Wiki attachment upload (Azure DevOps REST)**  
  - Use **Attachments – Create (Wiki)** with the file name in the `name` **query** parameter and `api-version=7.1`, not a path segment such as `.../attachments/{fileName}`.  
  - Send the file as **Base64**, then transmit those ASCII characters as **UTF-8 bytes** with `Content-Type: application/octet-stream`. Raw file bytes caused HTTP 500 (*invalid Base-64 string*); `text/plain` caused HTTP 400 (*Content-Type not supported for PUT*).  
  - When the wiki page has a version, send `versionDescriptor.versionType=branch` and `versionDescriptor.version` (aligned with `normalizeWikiVersionForGitApi` in `src/ado-wiki-api.ts`) so uploads land on the correct branch.  
  - Failed uploads now include **HTTP status** and response body details when available.

### Added

- Maintainer documentation: [`docs/wiki-attachments.md`](docs/wiki-attachments.md) (endpoint shape, body encoding, manifest / credentials).  
- Unit tests for attachment upload URL construction and request shape (`tests/unit/attachment-service.spec.ts`).

### Changed

- **README**: long technical attachment notes replaced with a short **Developer documentation** link to `docs/wiki-attachments.md`.  
- **README**: `test` script description updated (Vitest).

[Unreleased]: https://github.com/bthos/azure-devops-wiki-editor/compare/v3.1.7...HEAD
[3.1.7]: https://github.com/bthos/azure-devops-wiki-editor/compare/v3.1.5...v3.1.7
[3.1.5]: https://github.com/bthos/azure-devops-wiki-editor/compare/v3.1.0...v3.1.5
[3.1.0]: https://github.com/bthos/azure-devops-wiki-editor/compare/v3.0.1...v3.1.0
[3.0.1]: https://github.com/bthos/azure-devops-wiki-editor/releases/tag/v3.0.1
