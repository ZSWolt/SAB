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
    // empty spacers between the boxes (classe puts one first) don't count
    const kids = (Array.from(g.children) as HTMLElement[]).filter((k) => clean(k.textContent ?? '') || k.querySelector('input, textarea, select'));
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
  // 2: underlined or a button, 1: only a blank-like class, 0: not a blank
  const score = (el: HTMLElement) => {
    const st = view?.getComputedStyle(el);
    const underlined = !!st && st.borderBottomStyle !== 'none' && st.borderBottomStyle !== '' && parseFloat(st.borderBottomWidth || '0') > 0;
    return underlined || el.getAttribute('role') === 'button' ? 2 : BLANK_CLASS.test(el.className) ? 1 : 0;
  };
  const found = Array.from(doc.querySelectorAll<HTMLElement>('span, u, ins, div, b')).filter((el) => {
    if (el.closest(SKIP) || el.children.length || clean(el.textContent ?? '') && !/^_+$/.test(clean(el.textContent ?? ''))) return false;
    // the text around it: the parent, or up to 2 more levels (classe wraps each blank alone)
    let up = el.parentElement;
    for (let i = 0; up && i < 2 && clean(up.textContent ?? '').length < 15; i++) up = up.parentElement;
    if (clean(up?.textContent ?? '').length < 15) return false;
    return score(el) > 0;
  });
  // one blank per spot: of two side by side (classe: a drop area next to the underlined box), the stronger one
  return found.filter((el) => !found.some((o) => o !== el && o.parentElement === el.parentElement && score(o) > score(el)));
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

export interface SortBoxes { categories: { name: string; target: HTMLElement; card: HTMLElement }[]; items: HTMLElement[] }

/** Categories with a "select … and press here" area, and the statements to sort into them. */
/** Text an element shows that may not be in its DOM text: attributes and CSS ::before / ::after. */
function shownText(el: HTMLElement): string {
  const view = el.ownerDocument.defaultView;
  const pseudo = (p: string) => {
    const c = view?.getComputedStyle(el, p).content ?? '';
    return c && c !== 'none' && c !== 'normal' ? c.replace(/^["']|["']$/g, '') : '';
  };
  const data = Object.values(el.dataset ?? {}).join(' ');
  return [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('placeholder'), data, pseudo('::before'), pseudo('::after')].filter(Boolean).join(' ');
}

const dashed = (el: HTMLElement) => {
  const st = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !!st && /dashed|dotted/.test(`${st.borderTopStyle} ${st.borderBottomStyle} ${st.borderStyle}`);
};

/** The card around a drop area: up while it holds no other area. */
function cardOf(t: HTMLElement, all: HTMLElement[]): HTMLElement {
  let card: HTMLElement = t;
  while (card.parentElement && card.parentElement !== card.ownerDocument.body && !all.some((o) => o !== t && card.parentElement!.contains(o))) card = card.parentElement;
  return card;
}

/** The card's own short title (a heading-like child, else its text without the area). */
function cardTitle(card: HTMLElement, t: HTMLElement): string {
  const head = Array.from(card.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [class*="title" i], [class*="head" i], [class*="name" i]')).find((h) => !h.contains(t) && clean(h.textContent ?? '').length >= 2);
  return clean((head?.textContent ?? (card.textContent ?? '').replace(t.textContent ?? '', '')) || '').slice(0, 40);
}

export function sortBoxes(doc: Document = document): SortBoxes | null {
  // drop areas: "select … and press here" (in the text, an attribute or CSS ::before), or a dashed box
  const cands: HTMLElement[] = [];
  doc.querySelectorAll<HTMLElement>('div, span, p, button, section, [role="button"]').forEach((el) => {
    if (el.closest(SKIP)) return;
    const own = el.textContent ?? '';
    const byText = TARGET_RE.test(own) && !Array.from(el.children).some((c) => TARGET_RE.test(c.textContent ?? ''));
    const byShown = !byText && TARGET_RE.test(shownText(el));
    const byDash = !byText && !byShown && dashed(el) && words(own) <= 12 && !el.querySelector('input, textarea, select');
    if (byText || byShown || byDash) cands.push(el);
  });
  // innermost only, and a dashed box counts only inside a card with a short title
  let targets = cands.filter((t) => !cands.some((o) => o !== t && t.contains(o)));
  targets = targets.filter((t) => TARGET_RE.test(`${t.textContent ?? ''} ${shownText(t)}`) || (cardTitle(cardOf(t, targets), t).length >= 2 && cardTitle(cardOf(t, targets), t).length <= 40));
  if (targets.length < 2) return null;
  const cards = targets.map((t) => cardOf(t, targets));
  const categories = targets.map((t, i) => ({ name: cardTitle(cards[i], t), target: t, card: cards[i] }));
  if (categories.some((c) => !c.name)) return null;
  // the statements: the biggest group of 3+ text boxes outside the cards (clickable or not; one extra child allowed)
  let best: HTMLElement[] = [];
  doc.querySelectorAll<HTMLElement>('div, ul, ol, section').forEach((g) => {
    if (g.closest(SKIP) || cards.some((c) => c.contains(g) || g.contains(c))) return;
    const kids = Array.from(g.children) as HTMLElement[];
    const boxes = kids.filter((k) => {
      const n = words(clean(k.textContent ?? ''));
      return n >= 2 && n <= 25 && !k.querySelector('input, textarea, select, h1, h2, h3, h4, h5');
    });
    if (boxes.length >= 3 && kids.length - boxes.length <= 1 && boxes.length > best.length) best = boxes;
  });
  return best.length >= 3 ? { categories, items: best } : null;
}

/** Text for Claude about the generic activities on this page, or ''. */
export function describeGeneric(doc: Document = document): string {
  const out: string[] = [];
  const bank = wordBank(doc);
  if (bank) {
    bank.blanks.forEach((b, i) => b.setAttribute('data-sab-zone', String(i + 1)));
    // not part of the text: the word bank itself, hidden lists (classe keeps a <select> per blank), hidden parts
    const drop = [...bank.words, ...Array.from(bank.host.querySelectorAll<HTMLElement>('select, [hidden], .ng-hide'))];
    drop.forEach((d) => d.setAttribute('data-sab-drop', ''));
    const copy = bank.host.cloneNode(true) as HTMLElement;
    bank.blanks.forEach((b) => b.removeAttribute('data-sab-zone'));
    drop.forEach((d) => d.removeAttribute('data-sab-drop'));
    copy.querySelectorAll('[data-sab-drop]').forEach((d) => d.remove());
    // shortcut: classe shows the chosen word in a '.text-in-select' box next to the blank; not the text — revisit when classe changes its markup
    copy.querySelectorAll('.box_and_blank > :not(span)').forEach((d) => !d.querySelector('[data-sab-zone]') && !d.matches('[data-sab-zone]') && d.remove());
    copy.querySelectorAll('[data-sab-zone]').forEach((z) => z.replaceWith(doc.createTextNode(` [[${z.getAttribute('data-sab-zone')}]] `)));
    out.push(`[פעילות השלמה מבנק מילים: לוחצים על מילה ואז על החור]\nהטקסט (החורים מסומנים [[מספר]]):\n${clean(copy.textContent ?? '')}\nמילים לבחירה: ${bank.words.map((w) => clean(w.textContent ?? '')).join(' | ')}`);
  }
  const sort = sortBoxes(doc);
  if (sort) {
    out.push(`[פעילות מיון: בוחרים פריטים ולוחצים על הקטגוריה]\nקטגוריות: ${sort.categories.map((c, i) => `${i + 1}. ${c.name}`).join(' | ')}\nפריטים: ${sort.items.map((x) => clean(x.textContent ?? '')).join(' | ')}`);
  }
  return out.join('\n\n');
}
