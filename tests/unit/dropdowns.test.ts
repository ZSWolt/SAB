import { describe, expect, it } from 'vitest';
// @ts-expect-error vite raw import
import html from '../fixtures/choices.html?raw';
import { findFieldGroups, describeFields } from '../../src/content/extract/fields';
import { OPTS_ATTR } from '../../src/content/extract/dropdowns';

const load = () => {
  document.head.innerHTML = (html as string).match(/<style>[\s\S]*?<\/style>/)![0];
  document.body.innerHTML = (html as string).replace(/^[\s\S]*<body[^>]*>|<script>[\s\S]*$/g, '');
};

describe('dropdowns that are not a plain visible select', () => {
  it('a custom dropdown, a Bootstrap-like one and a hidden select behind a styled box are select fields; a top-bar menu is not', () => {
    load();
    // what opening the custom one found (done in the browser by probeDropdowns)
    document.getElementById('ddA')!.setAttribute(OPTS_ATTR, JSON.stringify(['מחדלי ההנהגה', 'אסון טבע', 'מזל רע']));
    const fields = describeFields(findFieldGroups());
    expect(fields.map((f) => f.kind)).toEqual(['select', 'select', 'select']);
    expect(fields[0].options).toEqual(['מחדלי ההנהגה', 'אסון טבע', 'מזל רע']);
    expect(fields[1].options).toEqual(['הקונספציה', 'חוסר בנשק', 'מזג האוויר']); // read from its menu next to it
    expect(fields[2].options).toEqual(['ניצחה', 'הפסידה', 'נכשלה בהגנה']);
    expect(fields[0].context).toContain('הנשיא קציר');
    expect(fields.every((f) => !f.value)).toBe(true); // nothing chosen yet
  });
});
