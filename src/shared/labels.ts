/**
 * "שאלה 3 · א" from what Claude wrote in `question` / `part` (it copies the page's own numbering),
 * or the row's position when the question has no number. The answers tab and the chat use the
 * same label, so "תקצר את תשובה 3" means the row the student sees as "שאלה 3".
 */
export function questionLabel(question: string, part: string, fallback: number): string {
  const num = question.match(/\d{1,3}/)?.[0] ?? (/^[א-ת]['׳]?$/.test(question.trim()) ? question.trim() : String(fallback));
  const p = part.trim().replace(/^סעיף\s*/, '');
  return `שאלה ${num}${p && p.length <= 6 ? ` · ${p}` : ''}`;
}

/**
 * Labels for a whole list, never twice the same: when two answers would both be "שאלה 1"
 * (for example after "complete the missing"), the later one gets its place in the list.
 */
export function answerLabels(items: { question: string; part: string }[]): string[] {
  const used = new Set<string>();
  return items.map((a, i) => {
    let label = questionLabel(a.question, a.part, i + 1);
    if (used.has(label)) {
      label = `שאלה ${i + 1}`;
      for (let n = i + 1; used.has(label); n++) label = `שאלה ${n}`;
    }
    used.add(label);
    return label;
  });
}

/** Numbers for the questions without an answer: after the answers, skipping numbers already used. */
export function missingLabels(answerLabelList: string[], count: number): string[] {
  const used = new Set(answerLabelList);
  const out: string[] = [];
  for (let n = answerLabelList.length + 1; out.length < count; n++) {
    const label = `שאלה ${n}`;
    if (!used.has(label)) out.push(label);
  }
  return out;
}

// ---------- order by question number ----------

const HEB = 'אבגדהוזחטיכלמנסעפצקרשת';

/**
 * "3", "3.", "שאלה 3", "ב", "שאלה ב׳" → 3 / 2. Only a question number: "עמוד 3 - מה העמדה שלי" or
 * a date inside a title is not one → undefined.
 */
export function questionNumber(text: string): number | undefined {
  const q = text.match(/(?:שאלה|\bquestion|\bq)\s*\.?\s*(\d{1,3})(?!\d)/i);
  if (q) return Number(q[1]);
  const lead = text.match(/^\s*(\d{1,3})(?![\d/.:-]\d)/);
  if (lead && !/^\s*\d{1,3}\s*[-/.]\s*\d/.test(text)) return Number(lead[1]);
  const t = text.replace(/^\s*שאלה\s*/, '').trim();
  const m = t.match(/^([א-ת])['׳]?$/);
  return m ? HEB.indexOf(m[1].replace(/[ךםןףץ]/, (c) => 'כמנפצ'['ךםןףץ'.indexOf(c)])) + 1 || undefined : undefined;
}

/** "שאלה 3", "שאלה ב׳", "Question 3", "Q3" → the number (or letter) as written. */
const Q_RE = /(?:שאלה\s*(\d{1,3}|[א-ת]['׳]?)(?![א-ת])|\b(?:question|q)\s*\.?\s*(\d{1,3})(?!\d))/i;
const rawNum = (t: string): string | undefined => {
  const m = t.match(Q_RE);
  return m ? (m[1] ?? m[2]) : undefined;
};

function partRank(part: string): string {
  const p = part.trim().replace(/^סעיף\s*/, '');
  if (!p) return '';
  const heb = HEB.indexOf(p[0]);
  if (heb >= 0) return `a${String(heb).padStart(2, '0')}${p}`;
  return `b${p.toLowerCase()}`;
}

/** Page of a row: its own page, or the "p2." in a page-walk field id ("0:p2.3"). */
/** A walked field's place on its page: "…|p1.t2|<frame>|7" → tab 2, position 7. */
function placeOf(fieldId: string | null | undefined): number | undefined {
  const m = fieldId?.match(/\|p\d+\.t(\d+)\|[^|]*\|(\d+)$/);
  return m ? Number(m[1]) * 100000 + Number(m[2]) : undefined;
}

function pageOf(page: number | undefined, fieldId: string | null | undefined): number {
  if (page) return page;
  const m = fieldId?.match(/:p(\d+)\./);
  return m ? Number(m[1]) : 0;
}

export type OrderedRow =
  | { kind: 'answer'; index: number; label: string }
  | { kind: 'missing'; index: number; label: string };

interface Keyed {
  kind: 'answer' | 'missing';
  index: number;
  page: number;
  num: number;
  /** where the field is on the page (tab, then position), for tasks without numbers */
  at: number;
  part: string;
  pos: number;
  question: string;
  partText: string;
  explicit?: number;
}

/**
 * Answers and missing questions in one list, sorted like the page: by page, then question number,
 * then part (א, ב…). A row without a number stays right after the row before it. Labels are given
 * after sorting and never repeat; the data itself is not reordered (rows keep their index).
 */
/** The task's own number for a question: "שאלה 4" in the page text, else what Claude wrote. */
function taskNumber(questionText: string | undefined, question: string): number | undefined {
  const fromPage = (questionText ? rawNum(questionText) : undefined);
  if (fromPage) return questionNumber(fromPage);
  return questionNumber(question);
}

export function orderedRows(
  answers: { question: string; part: string; page?: number; field_id?: string | null; questionText?: string }[],
  missing: { field_id: string; context: string; page?: number }[] = [],
): OrderedRow[] {
  const keyed: Keyed[] = [];
  let lastNum = 0;
  let lastPage = 0;
  let lastAt = 0;
  const anyNumber = answers.some((a) => taskNumber(a.questionText, a.question) !== undefined);
  answers.forEach((a, i) => {
    const n = taskNumber(a.questionText, a.question);
    const own = pageOf(a.page, a.field_id);
    // a row without a number (or page) stays right after the row before it
    const page = own || (n === undefined ? lastPage : 0);
    if (n !== undefined) lastNum = n;
    lastPage = page;
    // a row without a field (an activity) stays right after the row before it
    const at = placeOf(a.field_id) ?? lastAt + 0.5;
    lastAt = at;
    keyed.push({ kind: 'answer', index: i, page, num: n ?? lastNum + 0.5, at, part: partRank(a.part), pos: i, question: a.question, partText: a.part, explicit: n });
  });
  missing.forEach((m, i) => {
    const raw = rawNum(m.context);
    const n = raw ? questionNumber(raw) : undefined;
    // a task without numbers (classe): a missing answer goes where its field is
    keyed.push({ kind: 'missing', index: i, page: pageOf(m.page, m.field_id), num: n ?? (anyNumber ? Number.MAX_SAFE_INTEGER : 0.5), at: placeOf(m.field_id) ?? Number.MAX_SAFE_INTEGER, part: '', pos: answers.length + i, question: raw ?? '', partText: '', explicit: n });
  });
  // page, then the task's number and part, then where the field is on the page, then the order Claude gave
  keyed.sort((x, y) => x.page - y.page || x.num - y.num || (x.part < y.part ? -1 : x.part > y.part ? 1 : 0) || x.at - y.at || x.pos - y.pos);

  // The number is the question's place in the task (1, 2, 3 …), not the number written in it.
  // Parts of one question (same page and number, or the same question text) share a number.
  const used = new Set<string>();
  let n = 0;
  let prev: Keyed | null = null;
  return keyed.map((k) => {
    const sameQuestion =
      !!prev && prev.page === k.page && (k.explicit !== undefined ? prev.explicit === k.explicit : prev.explicit === undefined && !!k.question.trim() && prev.question.trim() === k.question.trim());
    if (!sameQuestion) n++;
    prev = k;
    const p = k.partText.trim().replace(/^סעיף\s*/, '');
    let label = `שאלה ${n}${p && p.length <= 6 ? ` · ${p}` : ''}`;
    for (let c = 2; used.has(label); c++) label = `${label.replace(/ \(\d+\)$/, '')} (${c})`;
    used.add(label);
    return { kind: k.kind, index: k.index, label } as OrderedRow;
  });
}
