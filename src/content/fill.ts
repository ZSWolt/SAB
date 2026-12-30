import type { FillItem, FillOutcome } from '../shared/types';
import { chooseInDropdown } from './extract/dropdowns';
import { blankLines, blankSpots, findField, isSelectedBox, type FieldGroup } from './extract/fields';
import { simplify } from './text';

interface Undo {
  restore: () => void;
}
const undoStack: Undo[] = [];
const HIGHLIGHT = '2px solid #22c55e';

function highlight(el: Element) {
  const h = el as HTMLElement;
  const prev = h.style.outline;
  h.style.outline = HIGHLIGHT;
  h.style.outlineOffset = '2px';
  undoStack.push({ restore: () => (h.style.outline = prev) });
}

function fire(el: Element, ...types: string[]) {
  for (const t of types) el.dispatchEvent(new Event(t, { bubbles: true }));
}

/** Sets a value the way a user would, so React/Angular/Vue forms notice it. */
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  const prev = el.value;
  el.focus();
  if (setter) setter.call(el, value);
  else el.value = value;
  fire(el, 'input', 'change');
  el.blur();
  undoStack.push({
    restore: () => {
      if (setter) setter.call(el, prev);
      else el.value = prev;
      fire(el, 'input', 'change');
    },
  });
}

/** Writes each cell into the editor's table (row and column as in the table, header row included). */
function fillTable(el: HTMLElement, cells: { row: number; col: number; text: string }[]): number {
  const table = el.querySelector('table');
  if (!table) return 0;
  let placed = 0;
  for (const c of cells) {
    const td = table.rows[c.row]?.cells[c.col];
    if (!td) continue;
    td.replaceChildren();
    c.text.split('\n').forEach((line, i) => {
      if (i) td.appendChild(el.ownerDocument.createElement('br'));
      td.appendChild(el.ownerDocument.createTextNode(line));
    });
    placed++;
  }
  // tell the editor (TinyMCE / React) that the content changed
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return placed;
}

/** Questions written inside the box: each answer goes on its blank line (row k = the k-th blank line). */
function fillTemplate(el: HTMLElement, cells: { row: number; col: number; text: string }[]): number {
  const spots = blankSpots(el);
  let placed = 0;
  for (const c of cells) {
    const spot = spots[c.row - 1];
    if (!spot || !c.text) continue;
    const line = spot.node;
    const prev = line.data;
    const text = c.text.replace(/\n+/g, ' ');
    // a blank after the question on the same line: keep the question, the answer replaces only the blank
    line.data = spot.inline ? prev.replace(/_{4,}[\s_]*$/, text) : text;
    undoStack.push({ restore: () => (line.data = prev) });
    placed++;
  }
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return placed;
}

/**
 * The text we put on the page: one line break between parts (never an empty line), Hebrew letters in
 * their plain form (not presentation forms like U+FB3B), and no invisible direction marks or
 * zero-width characters, which render in another font and look odd in a submitted answer.
 */
export function cleanFillText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\uFB1D-\uFB4F]/g, (c) => c.normalize('NFKC'))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00AD]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n\s*\n+/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

function setRichText(el: HTMLElement, value: string) {
  const prev = el.innerHTML;
  el.focus();
  let done = false;
  try {
    const sel = el.ownerDocument.getSelection();
    if (sel) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
      // several lines: line breaks inside one paragraph (like Shift+Enter). insertText would make a new
      // paragraph per line, and editors put a big gap between paragraphs
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      done = value.includes('\n')
        ? el.ownerDocument.execCommand?.('insertHTML', false, value.split('\n').map(esc).join('<br>')) ?? false
        : el.ownerDocument.execCommand?.('insertText', false, value) ?? false;
    }
  } catch {
    done = false;
  }
  if (!done || simplify(el.textContent ?? '') !== simplify(value)) {
    el.innerHTML = '';
    value.split('\n').forEach((line, i) => {
      if (i) el.appendChild(el.ownerDocument.createElement('br'));
      el.appendChild(el.ownerDocument.createTextNode(line));
    });
    fire(el, 'input', 'change');
  }
  el.blur();
  undoStack.push({ restore: () => { el.innerHTML = prev; fire(el, 'input'); } });
}

/** Score how well an option label matches the wanted answer (1 = exact). */
export function matchScore(label: string, wanted: string): number {
  const a = simplify(label);
  const b = simplify(wanted);
  if (!a || !b) return 0;
  if (a === b) return 1;
  // "ב. 1948" vs "1948" or "ב" alone
  const stripPrefix = (s: string) => s.replace(/^([א-תa-z]|\d{1,2})\s+/, '');
  if (stripPrefix(a) === stripPrefix(b)) return 0.95;
  if (b.length <= 2 && a.startsWith(b + ' ')) return 0.9;
  if (a.includes(b) || b.includes(a)) return 0.6 + 0.3 * (Math.min(a.length, b.length) / Math.max(a.length, b.length));
  const wa = new Set(a.split(' '));
  const wb = b.split(' ');
  const common = wb.filter((w) => wa.has(w)).length;
  return (common / Math.max(wa.size, wb.length)) * 0.6;
}

function isChecked(el: Element): boolean {
  return el instanceof HTMLInputElement ? el.checked : isSelectedBox(el);
}

function pickOptions(group: FieldGroup, wanted: string): FillOutcome & { picked?: string[] } {
  const labels = group.optionLabels ?? [];
  // checkboxes may get several answers separated by ";" or newlines
  const wants = group.kind === 'checkbox' ? wanted.split(/\s*[;\n]\s*/).filter(Boolean) : [wanted];
  const picked: string[] = [];
  for (const w of wants) {
    let best = -1;
    let bestScore = 0;
    labels.forEach((l, i) => {
      const s = matchScore(l, w);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    if (best < 0 || bestScore < 0.45) continue;
    const el = group.elements[best] as HTMLElement;
    if (!isChecked(el)) {
      const prevChecked = group.elements.filter(isChecked) as HTMLElement[];
      el.click();
      if (el instanceof HTMLInputElement && !el.checked) {
        el.checked = true;
        fire(el, 'input', 'change');
      }
      // H5P answers (li role=radio/checkbox) listen to the keyboard too: Space selects
      if (!(el instanceof HTMLInputElement) && !isChecked(el)) {
        el.focus?.();
        for (const type of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, { key: ' ', code: 'Space', keyCode: 32, which: 32, bubbles: true, cancelable: true }));
      }
      undoStack.push({
        restore: () => {
          if (group.kind === 'radio' && prevChecked.length) prevChecked[0].click();
          else if (isChecked(el)) {
            if (el instanceof HTMLInputElement && el.type === 'radio') { el.checked = false; fire(el, 'change'); }
            else el.click();
          }
        },
      });
    }
    highlight(el.closest('label') ?? el);
    picked.push(labels[best]);
  }
  return picked.length
    ? { fieldId: group.id, ok: true, picked }
    : { fieldId: group.id, ok: false, message: 'לא מצאתי אפשרות מתאימה' };
}

function pickSelect(sel: HTMLSelectElement, wanted: string): boolean {
  let best = -1;
  let bestScore = 0;
  Array.from(sel.options).forEach((o, i) => {
    const s = matchScore(o.text, wanted);
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  });
  if (best < 0 || bestScore < 0.45) return false;
  const prev = sel.selectedIndex;
  sel.selectedIndex = best;
  fire(sel, 'input', 'change');
  undoStack.push({ restore: () => { sel.selectedIndex = prev; fire(sel, 'change'); } });
  return true;
}

/**
 * Like fillFields, and also custom dropdowns (open the list, click the option): those need to wait for
 * the list to appear. Never submits anything.
 * shortcut: "undo" does not restore a custom dropdown's earlier choice — revisit when someone asks for it.
 */
export async function fillFieldsAsync(items: FillItem[], doc: Document = document): Promise<FillOutcome[]> {
  const out: FillOutcome[] = [];
  for (const item of items) {
    const group = findField(item.fieldId, doc);
    const el = group?.elements[0];
    if (group?.kind === 'select' && el && el.tagName !== 'SELECT') {
      const ok = await chooseInDropdown(el as HTMLElement, item.option ?? item.value, matchScore).catch(() => false);
      if (ok) highlight(el);
      out.push(ok ? { fieldId: item.fieldId, ok } : { fieldId: item.fieldId, ok, message: 'לא הצלחתי לבחור ברשימה, אפשר לבחור ידנית' });
    } else out.push(...fillFields([item], doc));
  }
  return out;
}

/** Fills the given fields in this frame. Never submits anything. */
export function fillFields(items: FillItem[], doc: Document = document): FillOutcome[] {
  return items.map((raw) => {
    const item = { ...raw, value: cleanFillText(raw.value), cells: raw.cells?.map((c) => ({ ...c, text: cleanFillText(c.text) })) ?? raw.cells };
    const group = findField(item.fieldId, doc);
    if (!group) return { fieldId: item.fieldId, ok: false, message: 'השדה לא נמצא. אולי הדף השתנה, אז כדאי לפתור שוב' };
    const el = group.elements[0];
    try {
      switch (group.kind) {
        case 'text':
        case 'textarea':
          setNativeValue(el as HTMLInputElement, item.value);
          highlight(el);
          return { fieldId: item.fieldId, ok: true };
        case 'richtext': {
          if (item.cells?.length) {
            const placed = !el.querySelector('table') && blankLines(el).length ? fillTemplate(el as HTMLElement, item.cells) : fillTable(el as HTMLElement, item.cells);
            highlight(el);
            return placed === item.cells.length ? { fieldId: item.fieldId, ok: true } : { fieldId: item.fieldId, ok: placed > 0, message: `מולאו ${placed} מתוך ${item.cells.length} תאים בטבלה` };
          }
          setRichText(el as HTMLElement, item.value);
          highlight(el);
          return { fieldId: item.fieldId, ok: true };
        }
        case 'select': {
          if (el.tagName !== 'SELECT') return { fieldId: item.fieldId, ok: false, message: 'רשימה שצריך לפתוח: אפשר לבחור ידנית' };
          const ok = pickSelect(el as HTMLSelectElement, item.option ?? item.value);
          if (ok) highlight(el);
          return ok ? { fieldId: item.fieldId, ok } : { fieldId: item.fieldId, ok, message: 'לא מצאתי אפשרות מתאימה' };
        }
        case 'radio':
        case 'checkbox': {
          const { picked: _p, ...outcome } = pickOptions(group, item.option ?? item.value);
          return outcome;
        }
      }
    } catch (e) {
      return { fieldId: item.fieldId, ok: false, message: String(e) };
    }
  });
}

export function undoFill(): number {
  let n = 0;
  while (undoStack.length) {
    undoStack.pop()!.restore();
    n++;
  }
  return n;
}
