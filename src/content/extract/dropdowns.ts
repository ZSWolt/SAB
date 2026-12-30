import { getText, isRendered, normalize } from '../text';

/**
 * Dropdowns that are not a plain visible <select>:
 * - a custom one (a div / button that opens a list when clicked: role="combobox", aria-haspopup="listbox",
 *   .dropdown-toggle). Its options exist on the page only while it is open, so before reading the page we
 *   open each one, read the options and close it again, without choosing anything;
 * - a real <select> hidden behind a styled box (select2, choices, bootstrap-select …).
 */

export const OPTS_ATTR = 'data-sab-options';
const TRIGGER = '[role="combobox"], [aria-haspopup="listbox"], .dropdown-toggle';
const OPTION = '[role="option"], [role="listbox"] li, .dropdown-menu li, .dropdown-menu a, .dropdown-item';
const SKIN = /(^|[\s])(select2|select2-container|choices|bootstrap-select|chosen-container|selectize-control|ts-wrapper|ss-main)([\s]|$)/i;
const SKIN_WRAP = '.select2, .select2-container, .choices, .bootstrap-select, .chosen-container, .selectize-control, .ts-wrapper, .ss-main';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clean = (t: string) => normalize(t).replace(/\s+/g, ' ').trim();

/** The visible styled box that stands for a hidden <select> (its sibling or wrapper), or null. */
export function skinOf(sel: HTMLSelectElement): HTMLElement | null {
  const near = [sel.nextElementSibling, sel.previousElementSibling, sel.parentElement, sel.parentElement?.parentElement];
  for (const el of near) {
    if (el instanceof HTMLElement && el !== sel.ownerDocument.body && (SKIN.test(el.className) || el.getAttribute('role') === 'combobox') && isRendered(el)) return el;
  }
  return null;
}

/** Fixed / sticky bars (a player's top bar "אפשרויות נוספות ▾") hold menus, not questions. */
function inFixedBar(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  for (let cur: Element | null = el; cur && cur !== el.ownerDocument.body; cur = cur.parentElement) {
    const pos = view?.getComputedStyle(cur).position;
    if (pos === 'fixed' || pos === 'sticky') return true;
  }
  return false;
}

/** The custom dropdowns on the page, outermost only; not the styled box of a hidden <select> (that select is the field). */
export function dropdownTriggers(doc: Document, ignored: (el: Element) => boolean): HTMLElement[] {
  const list = Array.from(doc.querySelectorAll<HTMLElement>(TRIGGER)).filter((el) => {
    if (el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) return false;
    if (ignored(el) || !isRendered(el) || el.closest('[role="listbox"], .dropdown-menu') || inFixedBar(el)) return false;
    // the styled box of a hidden <select> next to it: that select is the field
    if ([el, el.parentElement].some((x) => x?.previousElementSibling?.tagName === 'SELECT' || x?.nextElementSibling?.tagName === 'SELECT')) return false;
    const wrap = el.closest(SKIN_WRAP);
    if (wrap && (wrap.querySelector('select') || wrap.previousElementSibling?.tagName === 'SELECT' || wrap.nextElementSibling?.tagName === 'SELECT')) return false;
    // a question has text around the dropdown (a sentence, a question line), a menu button does not
    let up: Element | null = el.parentElement;
    for (let i = 0; up && i < 3 && clean(getText(up)).length - clean(getText(el)).length < 10; i++) up = up.parentElement;
    return !!up && clean(getText(up)).length - clean(getText(el)).length >= 10;
  });
  return list.filter((el) => !list.some((o) => o !== el && o.contains(el)));
}

const optionText = (o: Element) => clean(o.getAttribute('aria-label') || getText(o));
const uniq = (xs: string[]) => [...new Set(xs.filter((x) => x && x.length <= 150))];

/** The list a dropdown points to (aria-controls / aria-owns), or its own .dropdown-menu next to it. */
function listOf(trigger: HTMLElement): Element | null {
  const doc = trigger.ownerDocument;
  for (const attr of ['aria-controls', 'aria-owns']) {
    const id = (trigger.getAttribute(attr) ?? '').split(/\s+/)[0];
    const el = id ? doc.getElementById(id) : null;
    if (el) return el;
  }
  return trigger.parentElement?.querySelector(':scope > .dropdown-menu, :scope > [role="listbox"]') ?? null;
}

/** The options we know for a dropdown: read earlier when we opened it, or in its list if that is on the page. */
export function dropdownOptions(trigger: HTMLElement): string[] {
  const saved = trigger.getAttribute(OPTS_ATTR);
  if (saved) {
    try {
      return JSON.parse(saved) as string[];
    } catch {
      /* ignore */
    }
  }
  const list = listOf(trigger);
  return list ? uniq(Array.from(list.querySelectorAll(OPTION)).map(optionText)) : [];
}

/** What the dropdown shows now, if it is one of its options (a placeholder like "בחרו" is not an answer). */
export function dropdownValue(trigger: HTMLElement): string {
  const shown = clean(getText(trigger));
  const opts = dropdownOptions(trigger);
  return opts.includes(shown) ? shown : '';
}

function point(el: Element) {
  const r = el.getBoundingClientRect();
  return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true, composed: true };
}

/** A real-looking click: pointer, mouse and click events at the center. */
export function press(el: Element) {
  const p = point(el);
  const ptr = (t: string) => typeof PointerEvent === 'function' && el.dispatchEvent(new PointerEvent(t, { ...p, pointerId: 1, isPrimary: true }));
  ptr('pointerdown');
  el.dispatchEvent(new MouseEvent('mousedown', p));
  ptr('pointerup');
  el.dispatchEvent(new MouseEvent('mouseup', p));
  el.dispatchEvent(new MouseEvent('click', p));
}

const visibleOptions = (doc: Document) => Array.from(doc.querySelectorAll(OPTION)).filter((o) => isRendered(o) && !o.closest('#sab-helper-host'));
const visibleItems = (doc: Document) => Array.from(doc.querySelectorAll('li, [role="option"]')).filter((o) => isRendered(o) && !o.closest('#sab-helper-host'));

/** Opens a dropdown and returns the option elements that appeared (or its own list's options). */
async function open(trigger: HTMLElement): Promise<{ options: Element[]; close: () => Promise<void> }> {
  const doc = trigger.ownerDocument;
  const before = new Set([...visibleOptions(doc), ...visibleItems(doc)]);
  press(trigger);
  await sleep(300);
  const own = listOf(trigger);
  let options = own ? Array.from(own.querySelectorAll(OPTION)).filter(isRendered) : [];
  if (!options.length) options = visibleOptions(doc).filter((o) => !before.has(o));
  if (!options.length) options = visibleItems(doc).filter((o) => !before.has(o));
  // the innermost option elements only (a li that holds an a: the a)
  options = options.filter((o) => !options.some((x) => x !== o && o.contains(x) && optionText(x) === optionText(o)));
  const close = async () => {
    const still = () => trigger.getAttribute('aria-expanded') === 'true' || options.some((o) => o.isConnected && isRendered(o));
    if (!still()) return;
    for (const t of [trigger, doc.activeElement ?? doc.body, doc.body]) t?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    await sleep(120);
    if (still()) {
      press(trigger);
      await sleep(150);
    }
    (doc.activeElement as HTMLElement | null)?.blur?.();
  };
  return { options, close };
}

/** One reading at a time: two at once (the panel's scan and a solve) would close each other's lists. */
let probing: Promise<void> = Promise.resolve();

/** Before reading the page: open each custom dropdown we don't know yet, read its options, close it. Never chooses. */
export function probeDropdowns(doc: Document, ignored: (el: Element) => boolean): Promise<void> {
  const run = probing.then(() => probeAll(doc, ignored));
  probing = run.catch(() => {});
  return run;
}

async function probeAll(doc: Document, ignored: (el: Element) => boolean): Promise<void> {
  for (const trigger of dropdownTriggers(doc, ignored)) {
    if (trigger.hasAttribute(OPTS_ATTR) || dropdownOptions(trigger).length) continue;
    try {
      const { options, close } = await open(trigger);
      trigger.setAttribute(OPTS_ATTR, JSON.stringify(uniq(options.map(optionText))));
      await close();
    } catch {
      trigger.setAttribute(OPTS_ATTR, '[]');
    }
  }
}

/** Chooses `wanted` in a custom dropdown: open it, click the best matching option, check it shows. */
export async function chooseInDropdown(trigger: HTMLElement, wanted: string, score: (label: string, wanted: string) => number): Promise<boolean> {
  const { options, close } = await open(trigger);
  let best: Element | null = null;
  let bestScore = 0;
  for (const o of options) {
    const s = score(optionText(o), wanted);
    if (s > bestScore) {
      bestScore = s;
      best = o;
    }
  }
  if (!best || bestScore < 0.45) {
    await close();
    return false;
  }
  const label = optionText(best);
  press(best);
  await sleep(200);
  await close();
  return score(clean(getText(trigger)), label) >= 0.45 || best.getAttribute('aria-selected') === 'true';
}
