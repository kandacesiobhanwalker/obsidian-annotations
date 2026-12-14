<div align="center">

# Annotations
### Highlights and comments in Obsidian's native sidebar

**A sleek sidebar panel for the current note's highlights and comments.**

A native sidebar containing only highlights and comments from the current Markdown note.

![badge](https://shieldcn.dev/badge/release-v0.0.8.svg?split=true&color=0088ff&labelColor=8e8e93&valueColor=f2f2f7&labelTextColor=48484a) [![badge](https://shieldcn.dev/badge/obsidian-≤1.5.0.svg?split=true&logo=obsidian&logoColor=8b5cf6&color=8b5cf6&labelColor=8e8e93&valueColor=f2f2f7&labelTextColor=48484a)](https://obsidian.md) [![badge](https://shieldcn.dev/github/kandacesiobhanwalker/obsidian-annotations/license.svg?split=true&color=0088ff&labelColor=8e8e93&valueColor=f2f2f7&labelTextColor=48484a)](https://github.com/kandacesiobhanwalker/obsidian-annotations) 

</div>

---

Open the Annotations sidebar using the highlighter ribbon icon or the command “Annotations: Open annotations”.

Supports ==Markdown highlights==, coloured HTML mark elements, %%Obsidian comments%% and HTML comments. Comments separated from the preceding highlight by whitespace are grouped with it. Standalone comments appear separately. Click an entry or press Enter/Space while focused to jump to its position. Reading view switches to editing view when jumping. Updates follow note switches and edits.

Colours use the theme’s default highlight colour and preserve mark classes, colour attributes and inline background/colour styles. No tasks, speech, settings, vault-wide index or automatic note modifications. Footnotes are not interpreted as comments.

Install: copy the highlights-companion folder to your vault’s .obsidian/plugins directory, reload Obsidian and enable Annotations in Community plugins.

Bundled comments can be collapsed using the comment icon next to the line number. Collapse state is retained while the view remains open.

Emoji colour prefixes on highlights use the corresponding --highlight-background-* theme variable and are hidden in the sidebar. Parented comments remain clickable without separate line labels.

## Changelog

v0.0.8
Adds a CodeMirror extension assigning block identities to multiline %% comments. The comments.css snippet uses hc-block-delimiter and hc-comment-hover to reveal both delimiters while any line in that block is hovered. Inline comments and source text are unchanged.

Adds sidebar editing. Highlight controls appear in order: line number, existing-comments toggle (if any), pencil to add a comment, then remove-highlight formatting. Comments have edit and delete controls. Editing uses an inline textarea with Save/Cancel (Cmd/Ctrl+Enter saves, Escape cancels). Deleting removes the comment and its delimiters. Removing highlight formatting preserves its content and child comments, stripping colour-prefix metadata along with highlight delimiters. Note edits use undoable editor transactions and stale-content checks.

Skips unchanged sidebar refreshes and prepares changed content offscreen before one swap. It preserves sidebar scroll position and discards superseded renders.

Centres empty messages and adds search and messages-square controls below the title. Search filters the current note’s highlight/comment text without redraws, retaining highlight context for matching child comments. Matching children temporarily expand their group. The messages-square control collapses all groups if any are expanded, otherwise expands all. Search text is kept separately for each note while the sidebar is open.

Keeps existing sidebar elements when surrounding note text changes. It updates annotation offsets and line labels in place, retaining search focus and collapse state. Annotation content changes still update the sidebar.

## License
(GPL 3.0)[LICENSE]
