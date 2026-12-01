import { getText } from '../text';

/**
 * Drag activities (H5P, used a lot in Moodle courses): "Drag the Words" (words into blanks in a text)
 * and "Drag and Drop" (items onto zones). They have no input fields, so we describe them for Claude:
 * the text with numbered blanks [[1]], the words to drag, and the zones by name.
 */

// H5P (drag-text / drag-question), Moodle ddwtos (span.draghome / span.drop), generic aria
export const DRAGGABLE = '.h5p-drag-draggable, .h5p-draggable, [aria-grabbed], [data-sab-draggable], .que.ddwtos span.draghome:not(.dragplaceholder)';
export const DROPZONE = '.h5p-drag-dropzone, .h5p-dropzone, [aria-dropeffect], [aria-label^="Drop Zone"], [data-sab-dropzone], .que.ddwtos span.drop';
/** Moodle ddwtos: the drop zones are chosen by keyboard (Space cycles the choices). */
export const isMoodleDrop = (z: Element) => z.matches('.que.ddwtos span.drop');
/** The choice number of a Moodle drag item (class "choice3"). */
export const choiceNo = (el: Element) => Number((el.getAttribute('class') ?? '').match(/(?:^|\s)choice(\d+)/)?.[1] ?? NaN);

const clean = (t: string) => t.replace(/\s+/g, ' ').trim();

/** Blanks in reading order (drag the words) or drop zones (drag and drop). */
export function dropzones(doc: Document = document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(DROPZONE)).filter((z) => !z.closest('#sab-helper-host'));
}

export function draggables(doc: Document = document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(DRAGGABLE)).filter((d) => !d.closest('#sab-helper-host') && clean(getText(d)));
}

/** A text for Claude describing the drag activity on this page, or ''. */
export function describeDrag(doc: Document = document): string {
  const zones = dropzones(doc);
  const items = draggables(doc);
  if (!zones.length || !items.length) return '';
  const words = [...new Set(items.map((d) => clean(getText(d))))];
  // drag the words: the zones sit inside the text; show the text with [[n]] in their place
  const host = zones[0].closest('.h5p-drag-droppable-words, .h5p-drag-text, .que.ddwtos .qtext, .h5p-question-content, [data-sab-dragtext]') as HTMLElement | null;
  if (host && zones.every((z) => host.contains(z))) {
    // mark the live zones and items first: selectors that need an ancestor (.que) don't match in a copy
    zones.forEach((z, i) => z.setAttribute('data-sab-zone', String(i + 1)));
    items.forEach((d) => d.setAttribute('data-sab-item', ''));
    const copy = host.cloneNode(true) as HTMLElement;
    zones.forEach((z) => z.removeAttribute('data-sab-zone'));
    items.forEach((d) => d.removeAttribute('data-sab-item'));
    copy.querySelectorAll('[data-sab-item], button, .h5p-question-buttons, .accesshide').forEach((b) => b.remove());
    copy.querySelectorAll('[data-sab-zone]').forEach((z) => z.replaceWith(doc.createTextNode(` [[${z.getAttribute('data-sab-zone')}]] `)));
    return `[פעילות גרירה: גוררים מילים לחורים בטקסט]\nהטקסט (החורים מסומנים [[מספר]]):\n${clean(copy.textContent ?? '')}\nמילים לגרירה: ${words.join(' | ')}`;
  }
  const names = zones.map((z, i) => clean(z.querySelector('.h5p-dropzone_label')?.textContent ?? '') || clean(z.getAttribute('aria-label') ?? '') || clean(getText(z)) || `אזור ${i + 1}`);
  return `[פעילות גרירה: גוררים פריטים לאזורים]\nאזורים: ${names.map((n, i) => `${i + 1}. ${n}`).join(' | ')}\nפריטים לגרירה: ${words.join(' | ')}`;
}

/** Mark the Words (H5P): the words that can be selected, inside their text. */
export function describeMarkWords(doc: Document = document): string {
  const box = doc.querySelector('.h5p-mark-the-words, .h5p-word-selection, [data-sab-markwords]');
  if (!box || !box.querySelector('[aria-selected]')) return '';
  return `[פעילות סימון מילים: לוחצים על המילים הנכונות בטקסט]\n${clean(box.textContent ?? '')}`;
}

/** Drag onto an image (Moodle ddimageortext / ddmarker): described, but filled by hand. */
export function describeImageDrag(doc: Document = document): string {
  return doc.querySelector('.que.ddimageortext .ddarea, .que.ddmarker .ddarea') ? '[גרירה על תמונה: את זה ממלאים ידנית, תכתוב ב-how בדיוק מה לגרור לאן]' : '';
}

// ---------- generic activities (CET and others): word bank, sort into categories ----------

const SKIP = '#sab-helper-host, nav, header, footer, input, textarea, select';
const BLANK_CLASS = /(^|[\s_-])(blank|gap|drop|slot|hole|answer-?box|empty)([\s_-]|$)/i;
const TARGET_RE = /press here|select the relevant|drop here|לחצ?ו? כאן|גרר?ו? לכאן|הניחו כאן|בחרו את/i;

const words = (t: string) => clean(t).split(' ').filter(Boolean).length;

/** A row of 3+ small clickable boxes (a word bank, or a list of statements). */
function boxGroups(doc: Document, maxWords: number, minWords = 1): HTMLElement[][] {
  const out: HTMLElement[][] = [];
  doc.querySelectorAll<HTMLElement>('div, ul, ol, section, span, p').forEach((g) => {
    if (g.closest(SKIP)) return;
    const kids = Array.from(g.children) as HTMLElement[];
    if (kids.length < 3 || kids.some((k) => k.querySelector('input, textarea, select'))) return;
    const ok = kids.every((k) => {
      const t = clean(k.textContent ?? '');
      const n = words(t);
      return t && n >= minWords && n <= maxWords && !k.querySelector('p, h1, h2, h3, h4');
    });
    if (!ok) return;
    // clickable: a button, role=button, draggable, or the page made it look clickable
    const view = doc.defaultView;
    const clickable = kids.filter((k) => k.tagName === 'BUTTON' || k.getAttribute('role') === 'button' || k.draggable || (view && view.getComputedStyle(k).cursor === 'pointer') || /word|chip|tag|option|box|item|card|drag/i.test(k.className));
    if (clickable.length >= kids.length - 1) out.push(kids);
  });
  // keep the innermost groups only
  return out.filter((g) => !out.some((o) => o !== g && g[0].contains(o[0])));
}

/** Empty blanks inside a text: empty inline boxes with an underline or a blank-like class. */
function blanksIn(doc: Document): HTMLElement[] {
  const view = doc.defaultView;
  return Array.from(doc.querySelectorAll<HTMLElement>('span, u, ins, div, b')).filter((el) => {
    if (el.closest(SKIP) || el.children.length || clean(el.textContent ?? '') && !/^_+$/.test(clean(el.textContent ?? ''))) return false;
    const parentText = clean(el.parentElement?.textContent ?? '');
    if (parentText.length < 15) return false;
    const st = view?.getComputedStyle(el);
    const underlined = !!st && st.borderBottomStyle !== 'none' && st.borderBottomStyle !== '' && parseFloat(st.borderBottomWidth || '0') > 0;
    return underlined || BLANK_CLASS.test(el.className) || el.getAttribute('role') === 'button';
  });
}

export interface WordBank { blanks: HTMLElement[]; words: HTMLElement[]; host: HTMLElement }

/** A text with blanks and a bank of words to put in them (click a word, then a blank). */
export function wordBank(doc: Document = document): WordBank | null {
  const blanks = blanksIn(doc);
  if (!blanks.length) return null;
  const bank = boxGroups(doc, 3).find((g) => g.length >= 3 && !g.some((k) => blanks.some((b) => k.contains(b))));
  if (!bank) return null;
  let host = blanks[0].parentElement as HTMLElement;
  while (host.parentElement && !blanks.every((b) => host.contains(b))) host = host.parentElement;
  return { blanks, words: bank, host };
}

export interface SortBoxes { categories: { name: string; target: HTMLElement }[]; items: HTMLElement[] }

/** Categories with a "select … and press here" area, and the statements to sort into them. */
export function sortBoxes(doc: Document = document): SortBoxes | null {
  const targets: HTMLElement[] = [];
  doc.querySelectorAll<HTMLElement>('div, span, p, button, [role="button"]').forEach((el) => {
    if (el.closest(SKIP) || !TARGET_RE.test(el.textContent ?? '')) return;
    if (Array.from(el.children).some((c) => TARGET_RE.test(c.textContent ?? ''))) return; // the innermost one
    targets.push(el);
  });
  if (targets.length < 2) return null;
  const categories = targets.map((t) => {
    // the card around the area: up while it holds no other target, then its own short title
    let card: HTMLElement = t;
    while (card.parentElement && !targets.some((o) => o !== t && card.parentElement!.contains(o))) card = card.parentElement;
    const title = clean((card.textContent ?? '').replace(t.textContent ?? '', '')).slice(0, 40);
    return { name: title, target: t };
  });
  const items = boxGroups(doc, 25, 2).find((g) => !g.some((k) => targets.some((t) => k.contains(t) || t.contains(k)))) ?? [];
  return items.length >= 2 ? { categories, items } : null;
}

/** Text for Claude about the generic activities on this page, or ''. */
export function describeGeneric(doc: Document = document): string {
  const out: string[] = [];
  const bank = wordBank(doc);
  if (bank) {
    bank.blanks.forEach((b, i) => b.setAttribute('data-sab-zone', String(i + 1)));
    const copy = bank.host.cloneNode(true) as HTMLElement;
    bank.blanks.forEach((b) => b.removeAttribute('data-sab-zone'));
    copy.querySelectorAll('[data-sab-zone]').forEach((z) => z.replaceWith(doc.createTextNode(` [[${z.getAttribute('data-sab-zone')}]] `)));
    out.push(`[פעילות השלמה מבנק מילים: לוחצים על מילה ואז על החור]\nהטקסט (החורים מסומנים [[מספר]]):\n${clean(copy.textContent ?? '')}\nמילים לבחירה: ${bank.words.map((w) => clean(w.textContent ?? '')).join(' | ')}`);
  }
  const sort = sortBoxes(doc);
  if (sort) {
    out.push(`[פעילות מיון: בוחרים פריטים ולוחצים על הקטגוריה]\nקטגוריות: ${sort.categories.map((c, i) => `${i + 1}. ${c.name}`).join(' | ')}\nפריטים: ${sort.items.map((x) => clean(x.textContent ?? '')).join(' | ')}`);
  }
  return out.join('\n\n');
}
