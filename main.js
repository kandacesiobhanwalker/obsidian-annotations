const { Plugin, ItemView, MarkdownView, MarkdownRenderer, Component, Notice, setIcon } = require('obsidian');
const { Decoration, ViewPlugin } = require('@codemirror/view');
const VIEW = 'highlights-companion';

// Offsets always refer to the original document, including CRLF line endings.
function parseAnnotations(source) {
  const masked = source.split('');
  const hide = (a, b) => { for (let i = a; i < b; i++) if (masked[i] !== '\n' && masked[i] !== '\r') masked[i] = ' '; };
  const front = source.match(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/);
  if (front) hide(0, front[0].length);
  let fence = null, offset = 0;
  for (const line of source.split(/(?<=\n)/)) {
    const m = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      hide(offset, offset + line.length);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && /^\s*$/.test(line.slice(m[0].length))) fence = null;
    } else if (m) { fence = m[1]; hide(offset, offset + line.length); }
    else if (/^(?: {4}|\t)/.test(line)) hide(offset, offset + line.length);
    offset += line.length;
  }
  let text = masked.join('');
  const inline = /(`+)([\s\S]*?)\1(?!`)/g;
  for (const m of text.matchAll(inline)) hide(m.index, m.index + m[0].length);
  text = masked.join('');
  const tokens = [], pattern = /%%([\s\S]*?)%%|<!--([\s\S]*?)-->|<mark\b([^>]*)>([\s\S]*?)<\/mark\s*>|==(?=\S)(\S(?:[\s\S]*?\S)?)==/gi;
  for (const m of text.matchAll(pattern)) {
    // An escaped opening delimiter is literal text.
    let slashes = 0; for (let p = m.index - 1; p >= 0 && source[p] === '\\'; p--) slashes++;
    if (slashes % 2) continue;
    const comment = m[1] !== undefined || m[2] !== undefined;
    let value = (comment ? m[1] ?? m[2] : m[4] ?? m[5]).trim();
    let color = null;
    if (!comment) {
      const marker = value.match(/^(🔴|🟠|🟡|🟢|🔵|🟣)(?:\uFE0F)?[ \t]*/u);
      if (marker) {
        color = { '🔴': 'red', '🟠': 'orange', '🟡': 'yellow', '🟢': 'green', '🔵': 'blue', '🟣': 'purple' }[marker[1]];
        value = value.slice(marker[0].length);
      }
    }
    if (!value) continue;
    tokens.push({ type: comment ? 'comment' : 'highlight', text: value, color, attrs: m[3] || '', start: m.index, end: m.index + m[0].length, groupEnd: m.index + m[0].length, comments: [] });
  }
  const entries = [];
  let previous = null;
  for (const token of tokens) {
    if (token.type === 'comment' && previous && /^\s*$/.test(source.slice(previous.groupEnd, token.start))) {
      previous.comments.push(token); previous.groupEnd = token.end;
    } else { entries.push(token); previous = token.type === 'highlight' ? token : null; }
  }
  return entries;
}

function annotationSignature(source, entries) {
  return JSON.stringify(entries.map(entry => [source.slice(entry.start, entry.end), entry.comments.map(comment => source.slice(comment.start, comment.end))]));
}

function annotationChange(source, item, action, value = '') {
  const raw = source.slice(item.start, item.end);
  if (action === 'add') {
    if (!value.trim() || value.includes('%%')) throw new Error('Enter a comment without %% delimiters.');
    return { from: item.groupEnd, to: item.groupEnd, text: ' %% ' + value + ' %%' };
  }
  if (action === 'delete') return { from: item.start, to: item.end, text: '' };
  if (action === 'edit') {
    const html = raw.startsWith('<!--');
    if (!value.trim() || value.includes(html ? '-->' : '%%')) throw new Error('Enter a comment without closing delimiters.');
    return { from: item.start, to: item.end, text: html ? '<!--' + value + '-->' : '%%' + value + '%%' };
  }
  if (action === 'unhighlight') {
    const text = raw.startsWith('==')
      ? raw.slice(2, -2).replace(/^(🔴|🟠|🟡|🟢|🔵|🟣)(?:\uFE0F)?[ \t]*/u, '')
      : raw.replace(/^<mark\b[^>]*>/i, '').replace(/<\/mark\s*>$/i, '');
    return { from: item.start, to: item.end, text };
  }
  throw new Error('Unknown annotation action.');
}

// Source offsets identify blocks independently of the editor's virtual DOM.
function commentBlocks(source) {
  const blocks = [];
  for (const entry of parseAnnotations(source)) {
    for (const item of [entry, ...entry.comments]) {
      if (item.type !== 'comment' || source.slice(item.start, item.start + 2) !== '%%') continue;
      if (source.slice(item.start, item.end).includes('\n')) blocks.push({ start: item.start, end: item.end });
    }
  }
  return blocks;
}

const blockCommentHover = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.disposed = false;
    this.pointer = null;
    this.blocks = commentBlocks(view.state.doc.toString());
    this.decorations = this.build();
  }
  build() {
    const ranges = [], doc = this.view.state.doc;
    for (const block of this.blocks) {
      const first = doc.lineAt(block.start), last = doc.lineAt(block.end - 1);
      for (let number = first.number; number <= last.number; number++) {
        const line = doc.line(number);
        if (!this.view.visibleRanges.some(r => line.to >= r.from && line.from <= r.to)) continue;
        ranges.push(Decoration.line({ attributes: { class: 'hc-comment-block', 'data-hc-comment-block': String(block.start) } }).range(line.from));
      }
      for (const [from, to] of [[block.start, block.start + 2], [block.end - 2, block.end]]) {
        if (this.view.visibleRanges.some(r => to >= r.from && from <= r.to)) ranges.push(Decoration.mark({ class: 'hc-block-delimiter' }).range(from, to));
      }
    }
    return Decoration.set(ranges, true);
  }
  update(update) {
    if (update.docChanged) this.blocks = commentBlocks(update.state.doc.toString());
    if (update.docChanged || update.viewportChanged) this.decorations = this.build();
    // CodeMirror applies the new line decorations after this update callback.
    queueMicrotask(() => { if (!this.disposed) this.syncHover(); });
  }
  syncHover() {
    const element = this.pointer && this.view.dom.ownerDocument.elementFromPoint(this.pointer.x, this.pointer.y);
    const line = element?.closest?.('.cm-line[data-hc-comment-block]');
    const id = line && this.view.dom.contains(line) ? line.getAttribute('data-hc-comment-block') : null;
    for (const el of this.view.dom.querySelectorAll('.cm-line[data-hc-comment-block]')) {
      el.classList.toggle('hc-comment-hover', id !== null && el.getAttribute('data-hc-comment-block') === id);
    }
  }
  destroy() { this.disposed = true; }
}, {
  decorations: value => value.decorations,
  eventHandlers: {
    mousemove(event) { this.pointer = { x: event.clientX, y: event.clientY }; this.syncHover(); },
    mouseleave() { this.pointer = null; this.syncHover(); }
  }
});

class HighlightsView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.generation = 0; this.collapsed = new Set(); this.searchStates = new Map(); }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Annotations'; }
  getIcon() { return 'highlighter'; }
  async onOpen() { await this.refresh(); }
  async onClose() { this.generation++; this.renderComponent?.unload(); }
  async refresh(force = false) {
    if (this.editing && this.plugin.noteView === this.editing.view && this.plugin.noteView?.file?.path === this.editing.path) return;
    this.editing = null;
    const generation = ++this.generation;
    const view = this.plugin.noteView;
    const file = view?.file;
    const source = file ? (view.editor ? view.editor.getValue() : await this.app.vault.cachedRead(file)) : '';
    if (generation !== this.generation) return;
    if (!force && this.renderedView === view && this.renderedPath === (file?.path ?? null) && this.source === source) return;
    const entries = file ? parseAnnotations(source) : [];
    const signature = annotationSignature(source, entries);
    for (const entry of entries) for (const item of [entry, ...entry.comments]) item.source = source;
    if (!force && this.renderedView === view && this.renderedPath === (file?.path ?? null) && this.signature === signature) {
      const collapsed = [];
      for (let i = 0; i < entries.length; i++) {
        const old = this.renderedEntries[i], fresh = entries[i];
        const oldKey = file.path + ':' + old.start;
        collapsed.push([oldKey, file.path + ':' + fresh.start, this.collapsed.has(oldKey)]);
        for (const [item, next] of [[old, fresh], ...old.comments.map((comment, j) => [comment, fresh.comments[j]])]) {
          item.start = next.start; item.end = next.end; item.groupEnd = next.groupEnd; item.source = source;
          item.updateLocation?.();
        }
        if (this.records?.[i]) this.records[i].key = file.path + ':' + fresh.start;
      }
      for (const [oldKey] of collapsed) this.collapsed.delete(oldKey);
      for (const [, newKey, wasCollapsed] of collapsed) if (wasCollapsed) this.collapsed.add(newKey);
      this.source = source;
      return;
    }
    const component = new Component(); component.load();
    const content = this.contentEl; content.addClass('hc-sidebar');
    // Build offscreen. The current sidebar remains intact until its replacement is complete.
    const root = content.ownerDocument.createElement('div'); root.className = 'hc-inner';
    let committed = false;
    try {
    if (!file) root.createDiv({ cls: 'hc-empty', text: 'Open a note to view its highlights and comments.' });
    else {
    root.createDiv({ cls: 'hc-title', text: file.basename });
    const records = [];
    const searchState = this.searchStates.get(file.path) ?? { open: false, query: '' };
    this.searchStates.set(file.path, searchState);
    const toolbar = root.createDiv({ cls: 'hc-toolbar hc-meta' });
    const searchButton = this.actionButton(toolbar, 'search', 'Search annotations', () => {
      searchState.open = !searchState.open;
      searchBox.hidden = !searchState.open;
      searchButton.setAttribute('aria-expanded', String(searchState.open));
      if (searchState.open) input.focus();
      else { searchState.query = ''; input.value = ''; applyFilter(); }
    });
    searchButton.setAttribute('aria-expanded', String(searchState.open));
    const allButton = this.actionButton(toolbar, 'messages-square', 'Collapse all comments', () => {
      const groups = records.filter(record => record.comments);
      const collapse = groups.some(record => !record.comments.hidden);
      for (const record of groups) {
        record.comments.hidden = collapse;
        if (collapse) this.collapsed.add(record.key); else this.collapsed.delete(record.key);
        record.update();
      }
      updateAllButton();
    });
    allButton.disabled = !entries.some(entry => entry.comments.length);
    const searchBox = root.createDiv({ cls: 'hc-search-box' });
    searchBox.hidden = !searchState.open;
    const input = searchBox.createEl('input', { attr: { type: 'search', placeholder: 'Search highlights and comments…', 'aria-label': 'Search annotations in this note' } });
    input.value = searchState.query;
    const noMatches = root.createDiv({ cls: 'hc-empty hc-no-matches', text: 'No matching highlights or comments.' });
    noMatches.hidden = true;
    const updateAllButton = () => {
      const anyOpen = records.some(record => record.comments && !record.comments.hidden);
      const label = anyOpen ? 'Collapse all comments' : 'Expand all comments';
      allButton.setAttribute('aria-label', label); allButton.setAttribute('title', label);
      allButton.setAttribute('aria-expanded', String(anyOpen));
    };
    const applyFilter = () => {
      const query = searchState.query.trim().toLocaleLowerCase();
      let count = 0;
      for (const record of records) {
        const childMatch = Boolean(query) && record.entry.comments.some(comment => comment.text.toLocaleLowerCase().includes(query));
        const match = !query || record.entry.text.toLocaleLowerCase().includes(query) || childMatch;
        record.card.hidden = !match;
        if (match) count++;
        if (record.comments) {
          record.comments.hidden = childMatch ? false : this.collapsed.has(record.key);
          record.update();
        }
      }
      noMatches.hidden = !entries.length || count !== 0;
      updateAllButton();
    };
    input.addEventListener('input', () => { searchState.query = input.value; applyFilter(); });
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault(); searchState.open = false; searchState.query = ''; input.value = ''; searchBox.hidden = true;
        searchButton.setAttribute('aria-expanded', 'false'); applyFilter(); searchButton.focus();
      }
    });
    if (!entries.length) root.createDiv({ cls: 'hc-empty', text: 'No highlights or comments in this note.' });
    for (const entry of entries) {
      if (generation !== this.generation) return;
      const card = root.createDiv({ cls: 'hc-card' });
      const record = { card, entry }; records.push(record);
      const row = await this.renderItem(card, entry, file, view, component, false, source);
      if (entry.comments.length) {
        const key = file.path + ':' + entry.start;
        const comments = card.createDiv({ cls: 'hc-comments', attr: { id: 'hc-comments-' + this.leaf.id + '-' + entry.start } });
        comments.hidden = this.collapsed.has(key);
        const toggle = row.createEl('button', { cls: 'hc-comment-toggle clickable-icon', attr: { type: 'button', 'aria-controls': comments.id } });
        setIcon(toggle, 'message-square');
        const update = () => {
          toggle.setAttribute('aria-expanded', String(!comments.hidden));
          const label = (comments.hidden ? 'Expand' : 'Collapse') + ' comments';
          toggle.setAttribute('aria-label', label);
          toggle.setAttribute('title', label);
        };
        Object.assign(record, { comments, key, update });
        update();
        toggle.addEventListener('click', () => {
          comments.hidden = !comments.hidden;
          if (comments.hidden) this.collapsed.add(record.key); else this.collapsed.delete(record.key);
          update(); updateAllButton();
        });
        for (const comment of entry.comments) await this.renderItem(comments, comment, file, view, component, true, source);
      }
      if (entry.type === 'highlight') {
        this.actionButton(row, 'pencil', 'Add comment', () => this.editComment(card, entry, file, view, entry.source, 'add'));
        this.actionButton(row, 'highlighter', 'Remove highlight formatting', () => this.applyChange(view, file, entry.source, entry, 'unhighlight'));
      }
    }
    applyFilter();
    this.records = records;
    }
    if (generation !== this.generation) return;
    const scrollTop = content.scrollTop;
    const previous = this.renderComponent;
    content.replaceChildren(root);
    content.scrollTop = scrollTop;
    this.renderComponent = component;
    this.renderedView = view;
    this.renderedPath = file?.path ?? null;
    this.source = source;
    this.signature = signature;
    this.renderedEntries = entries;
    committed = true;
    previous?.unload();
    } finally { if (!committed) component.unload(); }
  }
  actionButton(row, icon, label, action) {
    const button = row.createEl('button', { cls: 'hc-action clickable-icon', attr: { type: 'button', 'aria-label': label, title: label } });
    setIcon(button, icon);
    button.addEventListener('click', e => { e.stopPropagation(); void action(); });
    return button;
  }
  async applyChange(view, file, source, item, action, value) {
    if (view.file?.path !== file.path) { new Notice('The note changed. Reopen the comment editor from the current note.'); return false; }
    try {
      if (view.getMode() !== 'source') await view.setState({ ...view.getState(), mode: 'source' });
      const editor = view.editor;
      if (!editor || editor.getValue() !== source) {
        new Notice('The note changed since this entry was displayed. Your draft has been kept. Cancel and reopen it to use the updated note.');
        if (!this.editing) await this.refresh();
        return false;
      }
      const change = annotationChange(source, item, action, value);
      // One editor transaction keeps the operation undoable in the note.
      editor.replaceRange(change.text, editor.offsetToPos(change.from), editor.offsetToPos(change.to), 'annotations');
      if (action === 'add') this.collapsed.delete(file.path + ':' + item.start);
      this.editing = null;
      await this.refresh();
      return true;
    } catch (error) { new Notice(error.message); return false; }
  }
  editComment(card, item, file, view, source, action = 'edit') {
    if (this.editing) { this.editing.input.focus(); return; }
    const form = card.createDiv({ cls: 'hc-edit-form' });
    const input = form.createEl('textarea', { cls: 'hc-comment-input', attr: { 'aria-label': action === 'add' ? 'New comment' : 'Edit comment', rows: '4' } });
    const raw = source.slice(item.start, item.end);
    input.value = action === 'add' ? '' : raw.startsWith('<!--') ? raw.slice(4, -3) : raw.slice(2, -2);
    this.editing = { input, view, path: file.path };
    const actions = form.createDiv({ cls: 'hc-edit-actions' });
    const save = actions.createEl('button', { text: 'Save', cls: 'mod-cta', attr: { type: 'button' } });
    const cancel = actions.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
    const submit = () => this.applyChange(view, file, source, item, action, input.value);
    save.addEventListener('click', () => void submit());
    cancel.addEventListener('click', () => { this.editing = null; void this.refresh(true); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); this.editing = null; void this.refresh(true); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); }
    });
    input.focus();
  }
  async renderItem(card, item, file, view, component, parented = false, source = this.source) {
    const button = card.createDiv({ cls: 'hc-item hc-' + item.type, attr: { role: 'button', tabindex: '0', 'aria-label': 'Jump to ' + item.type } });
    const body = button.createDiv({ cls: 'hc-text markdown-rendered' });
    let target = body;
    if (item.type === 'highlight') {
      target = body.createEl('mark');
      if (item.color) target.style.setProperty('background-color', 'var(--highlight-background-' + item.color + ', var(--text-highlight-bg))');
      // Parse attributes in an inert document, never insert source HTML directly.
      const parsed = new DOMParser().parseFromString('<mark ' + item.attrs + '></mark>', 'text/html').querySelector('mark');
      if (parsed) {
        target.className = parsed.className;
        for (const name of ['background', 'background-color', 'color', '--highlight-color']) {
          const value = parsed.style.getPropertyValue(name);
          if (value && !/url\s*\(/i.test(value)) target.style.setProperty(name, value);
        }
        for (const name of ['data-color', 'data-highlight']) if (parsed.hasAttribute(name)) target.setAttribute(name, parsed.getAttribute(name));
      }
    }
    await MarkdownRenderer.render(this.app, item.text, target, file.path, component);
    const row = card.createDiv({ cls: 'hc-meta' + (parented ? ' hc-comment-meta' : '') });
    const line = this.lineAt(source ?? '', item.start) + 1;
    const location = parented ? null : row.createEl('button', { cls: 'hc-location', attr: { type: 'button', 'aria-label': 'Jump to line ' + line, title: 'Jump to line ' + line } });
    const icon = location?.createSpan({ cls: 'hc-line-icon', attr: { 'aria-hidden': 'true' } });
    if (icon) {
      setIcon(icon, 'text-align-start');
      if (!icon.querySelector('svg')) setIcon(icon, 'align-left');
    }
    const lineNumber = location?.createSpan({ text: String(line) });
    item.updateLocation = () => {
      if (!location) return;
      const currentLine = this.lineAt(item.source ?? source, item.start) + 1;
      lineNumber.textContent = String(currentLine);
      location.setAttribute('aria-label', 'Jump to line ' + currentLine);
      location.setAttribute('title', 'Jump to line ' + currentLine);
    };
    const jump = async () => {
      if (view.file?.path !== file.path) { new Notice('The note changed. Select the updated sidebar entry.'); return; }
      if (view.getMode() !== 'source') await view.setState({ ...view.getState(), mode: 'source' });
      const editor = view.editor;
      if (!editor) return;
      if (editor.getValue() !== (item.source ?? source)) { await this.refresh(); new Notice('The note was edited. Select the updated entry.'); return; }
      const pos = editor.offsetToPos(item.start);
      this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
      editor.setCursor(pos); editor.scrollIntoView({ from: pos, to: pos }, true); editor.focus();
    };
    location?.addEventListener('click', () => void jump());
    button.addEventListener('click', e => { if (!e.target.closest('a')) void jump(); });
    button.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void jump(); } });
    if (item.type === 'comment') {
      this.actionButton(row, 'pencil', 'Edit comment', () => this.editComment(card, item, file, view, item.source ?? source));
      this.actionButton(row, 'trash-2', 'Delete comment', () => this.applyChange(view, file, item.source ?? source, item, 'delete'));
    }
    return row;
  }
  lineAt(source, offset) { return source.slice(0, offset).split('\n').length - 1; }
}

class HighlightsCompanion extends Plugin {
  async onload() {
    this.registerEditorExtension(blockCommentHover);
    this.noteView = this.app.workspace.getActiveViewOfType(MarkdownView);
    this.registerView(VIEW, leaf => new HighlightsView(leaf, this));
    this.addCommand({ id: 'open-sidebar', name: 'Open annotations', callback: () => this.openSidebar() });
    this.addRibbonIcon('highlighter', 'Annotations', () => this.openSidebar());
    const refresh = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.timer = null; for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) void leaf.view.refresh(); }, 150);
    };
    this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
      if (leaf?.view instanceof MarkdownView) this.noteView = leaf.view;
      else if (leaf && leaf.view.getViewType() !== VIEW && leaf.getRoot() === this.app.workspace.rootSplit) this.noteView = null;
      refresh();
    }));
    this.registerEvent(this.app.workspace.on('file-open', () => {
      const active = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (active) this.noteView = active;
      refresh();
    }));
    this.registerEvent(this.app.workspace.on('editor-change', (_editor, view) => { if (view === this.noteView) refresh(); }));
    this.registerEvent(this.app.vault.on('modify', file => { if (file.path === this.noteView?.file?.path) refresh(); }));
    this.registerEvent(this.app.workspace.on('css-change', refresh));
    this.registerEvent(this.app.workspace.on('layout-change', () => {
      if (this.noteView && !this.app.workspace.getLeavesOfType('markdown').includes(this.noteView.leaf)) { this.noteView = this.app.workspace.getActiveViewOfType(MarkdownView); refresh(); }
    }));
    this.app.workspace.onLayoutReady(() => { this.noteView = this.app.workspace.getActiveViewOfType(MarkdownView); refresh(); });
  }
  async openSidebar() {
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = this.app.workspace.getRightLeaf(false); if (!leaf) return; await leaf.setViewState({ type: VIEW, active: true }); }
    await this.app.workspace.revealLeaf(leaf);
    await leaf.view.refresh();
  }
  onunload() { clearTimeout(this.timer); }
}
module.exports = HighlightsCompanion;
module.exports.parseAnnotations = parseAnnotations;

module.exports.commentBlocks = commentBlocks;

module.exports.annotationChange = annotationChange;

module.exports.annotationSignature = annotationSignature;
