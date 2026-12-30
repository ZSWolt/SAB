import type { FieldInfo, FieldKind } from '../../shared/types';
import { deepQueryAll, getText, isRendered, normalize } from '../text';
import { findCustomChoices, stripBadge } from './choices';
import { dropdownOptions, dropdownTriggers, dropdownValue, skinOf } from './dropdowns';

/** A field group found in the DOM: one text box, or one set of radio/checkbox options. */
export interface FieldGroup {
  id: string;
  kind: FieldKind;
  /** The text input itself, or each option element. */
  elements: Element[];
  optionLabels?: string[];
}

const ID_ATTR = 'data-sab-id';
const KIND_ATTR = 'data-sab-kind';
const GROUP_ATTR = 'data-sab-group';
const TEXT_INPUT_TYPES = new Set(['', 'text', 'number', 'email', 'url', 'tel']);
/** Containers that usually hold exactly one question. */
const QUESTION_CONTAINERS = '[role="listitem"], .que, .question, .question-container, fieldset, [data-question-id], [class*="question" i]';

let counter = 0;
function nextId(): string {
  const w = window as unknown as { __sabCounter?: number };
  w.__sabCounter = (w.__sabCounter ?? counter) + 1;
  counter = w.__sabCounter;
  return `f${counter}`;
}

/** Editor toolbars (font, size, style pickers) are controls, not questions. */
const TOOLBAR = '[role="toolbar"], [role="menubar"], [class*="toolbar" i], .tox-editor-header, .mce-container, .mce-toolbar, .cke_top, .ql-toolbar';

export function inIgnoredArea(el: Element): boolean {
  // footers and cookie / consent banners hold sign-up boxes, never the task's questions
  return !!el.closest(`[role="search"], nav, header[role="banner"], #sab-helper-host, footer, [role="contentinfo"], [id*="cookie" i], [class*="cookie" i], [class*="consent" i], ${TOOLBAR}`);
}

/** A select that picks a font, size or text style. */
const FORMAT_OPTION = /^(\d{1,2}(\.\d)?\s*(px|pt|em)?|arial|times|david|courier|verdana|tahoma|helvetica|calibri|georgia|גופן|font|heading\s*\d?|כותרת\s*\d?|פסקה|paragraph|normal|רגיל|sans|serif)$/i;
function isFormatPicker(labels: string[]): boolean {
  const real = labels.filter(Boolean);
  return real.length >= 3 && real.filter((l) => FORMAT_OPTION.test(l.trim())).length >= real.length * 0.6;
}

function existingId(els: Element[]): string | null {
  for (const el of els) {
    const id = el.getAttribute(ID_ATTR) ?? el.getAttribute(GROUP_ATTR);
    if (id) return id;
  }
  return null;
}

/** Label of a native input / role option. */
export function optionLabel(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria?.trim()) return normalize(aria);
  // Moodle multichoice: the choice text is a div[data-region="answer-label"] linked by aria-labelledby
  const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter((id) => id && id !== el.id);
  if (by.length) {
    const t = by.map((id) => el.ownerDocument.getElementById(id)).filter((x): x is HTMLElement => !!x).map((x) => getText(x)).join(' ').trim();
    if (t) return t.replace(/\s+/g, ' ').trim();
  }
  const dataValue = el.getAttribute('data-value');
  if (dataValue?.trim()) return normalize(dataValue);
  if (el instanceof HTMLInputElement) {
    const labels = el.labels ? Array.from(el.labels) : [];
    const text = labels.map((l) => getText(l)).join(' ').trim();
    if (text) return text;
    const wrap = el.closest('label');
    if (wrap) {
      const t = getText(wrap);
      if (t) return t;
    }
    const next = el.nextElementSibling;
    if (next) {
      const t = getText(next);
      if (t) return t;
    }
    const parentText = el.parentElement ? getText(el.parentElement) : '';
    if (parentText && parentText.length < 200) return parentText;
    return el.value;
  }
  const own = getText(el);
  if (own) return own;
  return el.parentElement ? getText(el.parentElement).slice(0, 200) : '';
}

export function findFieldGroups(doc: Document = document): FieldGroup[] {
  const groups: FieldGroup[] = [];
  const seen = new Set<Element>();
  const radioGroups = new Map<string, Element[]>();
  const roleGroups = new Map<Element, { kind: FieldKind; els: Element[] }>();

  const all = deepQueryAll(
    doc,
    'input, textarea, select, [contenteditable], [role="textbox"], [role="radio"], [role="checkbox"]',
  );
  for (const el of all) {
    if (seen.has(el) || inIgnoredArea(el)) continue;
    const tag = el.tagName;
    const role = el.getAttribute('role');

    if (tag === 'INPUT') {
      const input = el as HTMLInputElement;
      const type = (input.getAttribute('type') ?? '').toLowerCase();
      if (input.disabled) continue;
      if (type === 'radio' || type === 'checkbox') {
        // the input itself is often visually hidden; check its label/container (hidden page = skip)
        if (!isRendered(input.closest('label') ?? input.parentElement ?? input)) continue;
        const key = `${type}|${input.form ? 'form' : 'doc'}|${input.name || Math.random()}`;
        // Unnamed checkboxes are independent; unnamed radios too.
        const list = radioGroups.get(key) ?? [];
        list.push(input);
        radioGroups.set(key, list);
        // keep document order by registering the group at its first element
        if (list.length === 1) groups.push({ id: '', kind: type as FieldKind, elements: list });
        continue;
      }
      if (!TEXT_INPUT_TYPES.has(type) || input.readOnly || !isRendered(input)) continue;
      groups.push({ id: '', kind: 'text', elements: [input] });
      continue;
    }
    if (tag === 'TEXTAREA') {
      const ta = el as HTMLTextAreaElement;
      if (ta.disabled || ta.readOnly || !isRendered(ta)) continue;
      groups.push({ id: '', kind: 'textarea', elements: [ta] });
      continue;
    }
    if (tag === 'SELECT') {
      const sel = el as HTMLSelectElement;
      // a real select hidden behind a styled box (select2, choices …) is still the field
      if (sel.disabled || (!isRendered(sel) && !skinOf(sel))) continue;
      const optionLabels = Array.from(sel.options).map((o) => normalize(o.text)).filter(Boolean);
      if (isFormatPicker(optionLabels)) continue;
      groups.push({ id: '', kind: 'select', elements: [sel], optionLabels });
      continue;
    }
    if (role === 'radio' || role === 'checkbox') {
      if (!isRendered(el)) continue;
      const container =
        el.closest('[role="radiogroup"], [role="group"], [role="list"], [role="listitem"]') ?? el.parentElement ?? el;
      const entry = roleGroups.get(container) ?? { kind: role as FieldKind, els: [] };
      entry.els.push(el);
      if (entry.els.length === 1) {
        roleGroups.set(container, entry);
        groups.push({ id: '', kind: role as FieldKind, elements: entry.els });
      }
      continue;
    }
    const editable = el.getAttribute('contenteditable');
    const isEditable = editable === '' || editable === 'true' || editable === 'plaintext-only' || role === 'textbox';
    if (isEditable) {
      // only the outermost editable
      const parentEditable = el.parentElement?.closest('[contenteditable="true"], [contenteditable=""], [role="textbox"]');
      if (parentEditable || !isRendered(el)) continue;
      el.querySelectorAll('*').forEach((c) => seen.add(c));
      groups.push({ id: '', kind: 'richtext', elements: [el] });
    }
  }

  // Custom dropdowns (a box that opens a list): a select field; its options were read when we opened it
  for (const t of dropdownTriggers(doc, inIgnoredArea)) {
    if (seen.has(t) || groups.some((g) => g.elements.some((e) => e === t || e.contains(t) || t.contains(e)))) continue;
    groups.push({ id: '', kind: 'select', elements: [t], optionLabels: dropdownOptions(t) });
  }

  // Clickable option boxes numbered 1, 2, 3… (e.g. CET) count as multiple-choice questions too.
  for (const c of findCustomChoices(doc)) {
    groups.push({ id: '', kind: c.multi ? 'checkbox' : 'radio', elements: c.items, optionLabels: c.labels });
  }
  // keep page order (position on the page decides the per-page field ids)
  groups.sort((a, b) => (a.elements[0].compareDocumentPosition(b.elements[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

  for (const g of groups) {
    g.id = existingId(g.elements) ?? nextId();
    if (g.kind === 'radio' || g.kind === 'checkbox') {
      g.elements.forEach((e) => {
        e.setAttribute(GROUP_ATTR, g.id);
        e.setAttribute(KIND_ATTR, g.kind);
      });
      g.optionLabels ??= g.elements.map(optionLabel);
    } else {
      g.elements[0].setAttribute(ID_ATTR, g.id);
      if (g.kind === 'select' && g.elements[0].tagName !== 'SELECT') g.elements[0].setAttribute(KIND_ATTR, 'select');
    }
  }
  return groups;
}

function commonAncestor(els: Element[]): Element {
  let anc: Element = els[0];
  for (const e of els.slice(1)) {
    while (!anc.contains(e) && anc.parentElement) anc = anc.parentElement;
  }
  return anc;
}

function belongsOnlyTo(container: Element, id: string): boolean {
  const marked = container.querySelectorAll(`[${ID_ATTR}], [${GROUP_ATTR}]`);
  for (const m of Array.from(marked)) {
    if ((m.getAttribute(ID_ATTR) ?? m.getAttribute(GROUP_ATTR)) !== id) return false;
  }
  return true;
}

/** The text of the question a field belongs to. */
/**
 * Moodle question (.que): the question number ("Question 3"), the question text, and for a field
 * that is one of several in the question, its own part: the stem of a match row, or the sentence
 * around a gap (gapselect / cloze / inline short answer) with the gap shown as ____.
 */
function moodleContext(group: FieldGroup, base: Element): string | null {
  const que = base.closest('.que');
  if (!que) return null;
  const no = que.querySelector('.info .no, .qno');
  const qtext = que.querySelector('.qtext');
  const parts: string[] = [];
  if (no) parts.push(normalize(getText(no)));
  const ids = new Set(group.elements);
  const inText = qtext && group.elements.some((e) => qtext.contains(e));
  if (qtext && !inText) parts.push(getText(qtext, { skipHidden: true }).slice(0, 1500));
  const row = base.closest('tr');
  const stem = row?.querySelector('td.text');
  if (stem) parts.push(`פריט: ${getText(stem)}`);
  if (inText) {
    // the sentence around the gap: the block that holds it, with this gap as ____ and other gaps as […]
    const block = (group.elements[0].closest('p, li, td, div') ?? qtext) as HTMLElement;
    const copy = block.cloneNode(true) as HTMLElement;
    const live = Array.from(block.querySelectorAll('input, select, textarea, [contenteditable]'));
    const cloned = Array.from(copy.querySelectorAll('input, select, textarea, [contenteditable]'));
    cloned.forEach((c, i) => c.replaceWith(copy.ownerDocument.createTextNode(ids.has(live[i]) ? ' ____ ' : ' […] ')));
    parts.push(getText(qtext!, { skipHidden: true, exclude: (x) => x.tagName === 'SELECT' }).slice(0, 800));
    parts.push(`החור: ${normalize(copy.textContent ?? '')}`);
  }
  return parts.filter(Boolean).join('\n');
}

export function fieldContext(group: FieldGroup): string {
  const base = commonAncestor(group.elements);
  const moodle = moodleContext(group, base);
  if (moodle && moodle.length >= 10) return moodle.slice(0, 2500);

  // A known per-question container (Google Forms list item, Moodle .que, fieldset...) holding only this field.
  const known = base.closest(QUESTION_CONTAINERS);
  if (known && belongsOnlyTo(known, group.id)) {
    const t = getText(known, { skipHidden: true });
    if (t.length >= 10) return t.slice(0, 2500);
  }

  // Otherwise go up while the ancestor contains no other field.
  let anc: Element = base;
  for (let i = 0; i < 10 && anc.parentElement && anc.parentElement !== anc.ownerDocument.body; i++) {
    if (!belongsOnlyTo(anc.parentElement, group.id)) break;
    anc = anc.parentElement;
  }
  let text = getText(anc, { skipHidden: true });

  // Too little text: borrow from the preceding siblings (the question is often right above the box).
  if (text.length < 25) {
    const before: string[] = [];
    let total = 0;
    for (let s = anc.previousElementSibling; s && total < 800; s = s.previousElementSibling) {
      if (!belongsOnlyTo(s, group.id)) break;
      const t = getText(s, { skipHidden: true });
      if (t) {
        before.unshift(t);
        total += t.length;
      }
    }
    text = normalize(`${before.join('\n')}\n${text}`);
  }
  return text.slice(-2500);
}

/** A clickable option box looks selected (aria or a selected/active/checked class). */
export function isSelectedBox(e: Element): boolean {
  if (e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true') return true;
  return /(^|[\s_-])(selected|active|checked|chosen|is-selected|is-active)($|[\s_-])/i.test(e.getAttribute('class') ?? '');
}

function currentValue(group: FieldGroup): string {
  const el = group.elements[0];
  switch (group.kind) {
    case 'text':
    case 'textarea':
      return (el as HTMLInputElement).value;
    case 'select': {
      if (el.tagName !== 'SELECT') return dropdownValue(el as HTMLElement);
      const sel = el as HTMLSelectElement;
      return sel.selectedIndex >= 0 ? normalize(sel.options[sel.selectedIndex].text) : '';
    }
    case 'richtext': {
      // a table with empty cells to fill is not an answer yet
      const t = readTable(el);
      if (t && t.rows.some((r) => r.some((c) => !c))) return '';
      // questions written inside the box with blank lines to answer on: not answered yet
      if (blankLines(el).length) return '';
      return getText(el);
    }
    case 'radio':
    case 'checkbox':
      return group.elements
        .map((e, i) => {
          const checked = e instanceof HTMLInputElement ? e.checked : isSelectedBox(e);
          return checked ? group.optionLabels?.[i] ?? '' : '';
        })
        .filter(Boolean)
        .join(', ');
  }
}

/** A line to write on: only underscores / dashes / dots (4+ underscores, or 6+ marks). */
const BLANK_LINE = /^[\s_\-–—.]+$/;
const isBlankLine = (t: string) => BLANK_LINE.test(t) && ((t.match(/_/g)?.length ?? 0) >= 4 || t.replace(/\s/g, '').length >= 6);

/** The text lines inside an editor (text nodes), in order. */
function textLines(el: Element): Text[] {
  const out: Text[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
  return out;
}

/** A question with its blank on the same line: "מה חושף השליח? ________". */
const INLINE_BLANK = /^(.*[^\s_\-–—.].*?)[\s]*(_{4,}[\s_]*)$/;

export interface BlankSpot {
  node: Text;
  question: string;
  /** the blank is at the end of the question's own line */
  inline: boolean;
}

/** The places to write on inside an editor, in order: blank lines, and blanks at the end of a question line. */
export function blankSpots(el: Element): BlankSpot[] {
  const out: BlankSpot[] = [];
  let question = '';
  for (const n of textLines(el)) {
    const t = n.data.trim();
    const m = INLINE_BLANK.exec(t);
    if (isBlankLine(t)) out.push({ node: n, question, inline: false });
    else if (m) out.push({ node: n, question: normalize(m[1]), inline: true });
    if (!isBlankLine(t)) question = normalize(m ? m[1] : t);
  }
  return out;
}

/** The text nodes that hold a place to write on, in order. */
export function blankLines(el: Element): Text[] {
  return blankSpots(el).map((s) => s.node);
}

/**
 * Questions the teacher wrote inside the answer box, each with a blank line under it or after it (classe):
 * as a table "question | answer", one row per blank, so it is answered and filled like a table.
 */
export function readTemplate(el: Element): { rows: string[][] } | null {
  const rows: string[][] = [['שאלה', 'תשובה'], ...blankSpots(el).map((s) => [s.question, ''])];
  return rows.length > 1 && rows.slice(1).some((r) => r[0]) ? { rows } : null;
}

/** The first table in an editor, as cell texts ('' = empty), when it has cells to fill. */
export function readTable(el: Element): { rows: string[][] } | null {
  const table = el.querySelector('table');
  if (!table) return null;
  const rows = Array.from(table.rows)
    .slice(0, 30)
    .map((tr) => Array.from(tr.cells).slice(0, 8).map((td) => normalize(td.textContent ?? '')));
  if (rows.length < 2 || !rows.some((r) => r.some((c) => !c))) return null;
  return { rows };
}

export function describeFields(groups: FieldGroup[]): FieldInfo[] {
  return groups.map((g, pos) => {
    const info: FieldInfo = { id: g.id, kind: g.kind, context: fieldContext(g), pos };
    const table = g.kind === 'richtext' ? readTable(g.elements[0]) : null;
    const template = g.kind === 'richtext' && !table ? readTemplate(g.elements[0]) : null;
    if (table) info.table = table;
    if (template) {
      info.table = template;
      info.template = true;
    }
    if (g.optionLabels) info.options = g.optionLabels;
    const value = currentValue(g);
    if (value) info.value = value.slice(0, 500);
    return info;
  });
}

export function findField(id: string, doc: Document = document): FieldGroup | null {
  const single = deepQueryAll(doc, `[${ID_ATTR}="${CSS.escape(id)}"]`)[0];
  if (single) {
    const tag = single.tagName;
    // a custom dropdown is marked select when found (never write text into it)
    const kind: FieldKind =
      single.getAttribute(KIND_ATTR) === 'select' ? 'select' : tag === 'TEXTAREA' ? 'textarea' : tag === 'SELECT' ? 'select' : tag === 'INPUT' ? 'text' : 'richtext';
    return { id, kind, elements: [single] };
  }
  const options = deepQueryAll(doc, `[${GROUP_ATTR}="${CSS.escape(id)}"]`);
  if (!options.length) return null;
  const first = options[0];
  const kind: FieldKind =
    first.getAttribute(KIND_ATTR) === 'checkbox' || (first as HTMLInputElement).type === 'checkbox' || first.getAttribute('role') === 'checkbox'
      ? 'checkbox'
      : 'radio';
  const custom = !(first instanceof HTMLInputElement) && !first.getAttribute('role');
  const labels = custom
    ? options.map((o) => stripBadge(getText(o)))
    : options.map(optionLabel);
  return { id, kind, elements: options, optionLabels: labels };
}
