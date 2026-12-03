import { beforeEach, describe, expect, it } from 'vitest';
import { findPagination } from '../../src/content/extract/pages';

beforeEach(() => {
  document.body.innerHTML = '';
});

const pager = (current: number, order = [3, 2, 1]) =>
  `<div class="pager">${order
    .map((n) => `<span style="background:${n === current ? 'rgb(255, 69, 0)' : 'rgb(136, 136, 136)'}">${n}</span>`)
    .join('')}</div>`;

describe('findPagination', () => {
  it('finds 3-2-1 page buttons and the orange (current) one', () => {
    document.body.innerHTML = `<div><p>שאלה</p><textarea></textarea></div>${pager(1)}`;
    const p = findPagination();
    expect(p?.buttons.map((b) => b.textContent)).toEqual(['1', '2', '3']);
    expect(p?.current).toBe(1);
    document.body.innerHTML = pager(2, [1, 2, 3]);
    expect(findPagination()?.current).toBe(2);
  });

  it('uses aria-current / active class when there is one', () => {
    document.body.innerHTML = `<ul class="pages"><li><a href="#">1</a></li><li class="active"><a href="#">2</a></li><li><a href="#">3</a></li></ul>`;
    const p = findPagination();
    expect(p?.buttons).toHaveLength(3);
    expect(p?.buttons[0].tagName).toBe('A');
    expect(p?.current).toBe(2);
  });

  it('ignores 1–5 rating scales and lone numbers', () => {
    document.body.innerHTML = `
      <fieldset><legend>כמה אהבת?</legend>
        ${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="s">${n}</label>`).join('')}
      </fieldset>
      <p>שאלה <span>4</span></p>`;
    expect(findPagination()).toBeNull();
  });

  it('needs consecutive numbers starting at 1', () => {
    document.body.innerHTML = `<div><button>2</button><button>3</button></div>`;
    expect(findPagination()).toBeNull();
  });
});

import { findStepper } from '../../src/content/extract/pages';
import { collapsedText } from '../../src/content/extract/index';

describe('CET player: page buttons with a screen-reader word, icons around them', () => {
  const bar = (inner: (n: number) => string) =>
    `<div class="navbar"><button aria-label="הקודם">‹</button><button aria-label="יציאה">⇥</button><span>${[4, 3, 2, 1].map((n) => `<button class="${n === 2 ? 'cur' : ''}">${inner(n)}</button>`).join('')}</span><button aria-label="מידע">i</button><button aria-label="הבא">›</button></div>`;
  it('"עמוד" in an sr-only span next to the number', () => {
    document.body.innerHTML = bar((n) => `<span class="sr-only">עמוד </span>${n}`);
    const p = findPagination()!;
    expect(p.buttons).toHaveLength(4);
    expect(p.current).toBe(2);
  });
  it('the number only in aria-label (an icon button)', () => {
    document.body.innerHTML = bar(() => '').replace(/<button class="(cur)?">/g, (_m, c, i) => `<button class="${c ?? ''}">`);
    document.querySelectorAll('.navbar span button').forEach((b, i) => b.setAttribute('aria-label', `עמוד ${4 - i}`));
    expect(findPagination()?.buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['עמוד 1', 'עמוד 2', 'עמוד 3', 'עמוד 4']);
  });
  it('"next" / "previous" without numbers; "exit" and "submit" are never a step', () => {
    document.body.innerHTML = `<button aria-label="הגשה">הגשה</button><div class="navbar"><button aria-label="הקודם">‹</button><button aria-label="יציאה">⇥</button><button aria-label="הבא">›</button></div>`;
    const st = findStepper()!;
    expect([st.prev.getAttribute('aria-label'), st.next.getAttribute('aria-label')]).toEqual(['הקודם', 'הבא']);
    document.body.innerHTML = `<form><button aria-label="הקודם">‹</button><button aria-label="הבא">›</button></form>`;
    expect(findStepper()).toBeNull(); // a form's "next" may submit
  });
});

describe('closed accordion sections', () => {
  it('reads the hidden panel under its title, not the open one twice', () => {
    document.body.innerHTML = `<button aria-expanded="true" aria-controls="a1">היבט צבאי</button><div id="a1">חללים, פצועים ושבויים בהיבט הצבאי.</div>
      <button aria-expanded="false" aria-controls="a2">היבט מדיני</button><div id="a2" hidden>הסכם הפרדת הכוחות עם מצרים נחתם בינואר 1974.</div>`;
    const t = collapsedText();
    expect(t).toContain('[היבט מדיני (חלק מקופל בדף)]');
    expect(t).toContain('הסכם הפרדת הכוחות');
    expect(t).not.toContain('חללים');
  });
});
