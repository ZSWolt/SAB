import { describe, it, expect } from 'vitest';
// @ts-expect-error vite raw import
import html from '../fixtures/classe-activities.html?raw';
import { sortBoxes, wordBank, describeGeneric } from '../../src/content/extract/h5p';

// markup copied from a real classe diagnostics report (tests/fixtures/classe-activities.html)
const load = () => {
  document.body.innerHTML = (html as string).replace(/^[\s\S]*<body[^>]*>|<script>[\s\S]*$/g, '');
};

describe('classe activities (real markup)', () => {
  it('word bank: 11 blanks, 11 words, text with numbered blanks and no hidden lists', () => {
    load();
    const bank = wordBank()!;
    expect(bank.blanks).toHaveLength(11);
    expect(bank.words.map((w) => w.textContent!.trim())).toContain('טירסיאס');
    expect(bank.words).toHaveLength(11);
    const text = describeGeneric();
    expect(text).toContain('אדיפוס מזמן אליו את [[1]] , הנביא [[2]]');
    expect(text).toContain('[[11]]');
    expect(text.split('טירסיאס').length).toBeLessThan(6); // the 11 hidden lists are not in the text
  });
  it('sort: two groups and six statements', () => {
    load();
    const s = sortBoxes()!;
    expect(s.categories.map((c) => c.name)).toEqual(['אדיפוס', 'טירסיאס']);
    expect(s.items).toHaveLength(6);
  });
});
