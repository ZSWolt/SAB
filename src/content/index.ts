import type { FillItem, FillOutcome } from '../shared/types';
import { extractFrame } from './extract';
import { tryOpenStoryBar } from './extract/story';
import { fillFieldsAsync, undoFill } from './fill';
import { findFieldGroups, inIgnoredArea } from './extract/fields';
import { probeDropdowns } from './extract/dropdowns';
import { extractAllPages, fillAcrossPages, navGoto, navOutlineFull, onWalkProgress } from './extract/pages';
import { pageStructure } from './structure';
import { runActivity } from './activities';
import { Panel } from './ui/panel';

// Runs in every frame. The background calls these through chrome.scripting.executeScript
// (same isolated world), so each frame answers for itself, including cross-origin iframes.
const api = {
  // Reads every page when the task has page buttons (1 2 3…), unless turned off in the settings.
  // before reading: open each custom dropdown once to read its options (never chooses anything)
  __sabExtract: async (opts?: { allPages?: boolean }) => {
    await probeDropdowns(document, inIgnoredArea).catch(() => {});
    return opts?.allPages === false ? extractFrame() : extractAllPages();
  },
  __sabFill: (items: FillItem[]) => fillAcrossPages(items),
  __sabUndo: () => undoFill(),
  __sabOpenStory: () => tryOpenStoryBar(),
  __sabStructure: () => pageStructure(),
  // --- the background's page/tab walk ---
  __sabNav: (op: { op: 'outline' | 'goto' | 'hide' | 'show'; page?: number; tab?: number }) => {
    // frames answer outline / goto too (some players keep the page buttons in an iframe); the helper is only on top
    if (window !== window.top && op.op !== 'outline' && op.op !== 'goto') return null;
    if (op.op === 'outline') return navOutlineFull();
    if (op.op === 'goto') return navGoto(op.page ?? 0, op.tab ?? 0);
    const host = document.getElementById('sab-helper-host');
    if (host) host.style.visibility = op.op === 'hide' ? 'hidden' : '';
    return true;
  },
  /** Matching / marking activities: clicks the boxes and marks the sentences (returns how many). */
  __sabActivity: (act: Parameters<typeof runActivity>[0]) => runActivity(act),
  /** This frame's address, so the background can find the same iframe again after it is rebuilt. */
  __sabWhere: () => ({ url: location.href, top: window === window.top }),
  /** Fills fields of this frame by their position among the page's field groups. */
  __sabFillAt: async (items: (FillItem & { pos: number })[]) => {
    const groups = findFieldGroups();
    const out: FillOutcome[] = [];
    for (const it of items) {
      const g = groups[it.pos];
      if (!g) {
        out.push({ fieldId: it.fieldId, ok: false, message: 'השדה לא נמצא בדף' });
        continue;
      }
      const [res] = await fillFieldsAsync([{ ...it, fieldId: g.id }]);
      out.push({ ...res, fieldId: it.fieldId });
    }
    return out;
  },
};
Object.assign(globalThis, api);

// While walking through the task's pages, tell the background which page we're on (and when we're
// paused because the tab is in the background), so the panel can show it.
onWalkProgress((p) => {
  try {
    chrome.runtime.sendMessage({ type: 'walk-progress', ...p }).catch(() => {});
  } catch {
    /* extension was updated */
  }
});

const w = window as unknown as { __sabPanel?: Panel; __sabVersion?: string };
const isTop = window === window.top;
const version = chrome.runtime.getManifest().version;

// After the extension updates, the old panel in an open tab is dead: replace it with a new one.
if (isTop && w.__sabVersion !== version && document.documentElement) {
  document.querySelectorAll('#sab-helper-host').forEach((el) => el.remove());
  const panel = new Panel();
  w.__sabPanel = panel;
  w.__sabVersion = version;

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'toggle') panel.toggle();
    if (msg?.type === 'solve-shortcut') panel.solve();
    if (msg?.type === 'fill-shortcut') panel.fillLast();
  });

  // Fallback for when Chrome didn't bind the shortcuts (taken by another extension).
  document.addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
      const k = e.code;
      if (k === 'KeyS') panel.toggle();
      else if (k === 'KeyA') panel.solve();
      else if (k === 'KeyF') panel.fillLast();
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
