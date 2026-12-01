export type FieldKind = 'text' | 'textarea' | 'richtext' | 'radio' | 'checkbox' | 'select';

/** An answerable field the reader found in one frame. `id` is local to that frame. */
export interface FieldInfo {
  id: string;
  kind: FieldKind;
  /** Text around the field: the question it belongs to. */
  context: string;
  /** Option labels, for radio / checkbox / select. */
  options?: string[];
  /** What is already filled in. */
  value?: string;
  /** Page number, when the task has page buttons (1, 2, 3…) and all pages were read. */
  page?: number;
  /** The task's section tab the field is on (CET: "שולחן כתיבה"), when there are such tabs. */
  section?: string;
  /** Position among all the page's field groups (findFieldGroups), used to find it again when filling. */
  pos?: number;
  /** A table inside an editor (a question to answer in a table): every cell's text, '' = empty. */
  table?: { rows: string[][] };
  /** The table is the questions written inside the answer box, each with a blank line to answer on. */
  template?: boolean;
}

/** One table cell to write, by row and column (0-based, header row included). */
export interface TableCell {
  row: number;
  col: number;
  text: string;
}

export interface StoryInfo {
  text: string;
  /** Why it was picked: 'hint' (class/id), 'frame' (separate frame), 'side' (right side panel), 'manual'. */
  source: string;
  title?: string;
}

export interface VideoInfo {
  /** Normalized https://www.youtube.com/watch?v=ID */
  url: string;
  title?: string;
}

/** A PDF / Google Doc / Drive file linked or embedded in the task (often the story). */
export interface DocumentRef {
  /** The link as it appears on the page. */
  url: string;
  /** Where to download it from (e.g. the Google Docs text export). */
  fetchUrl: string;
  kind: 'pdf' | 'gdoc' | 'drive';
  title: string;
  /** Embedded in the page (iframe/embed) rather than just linked. */
  embedded: boolean;
}

/** Everything the reader got from one frame. */
export interface FrameSnapshot {
  url: string;
  title: string;
  /** The page's main heading: the unit / task topic. */
  topic?: string;
  isTop: boolean;
  adapter: string;
  fields: FieldInfo[];
  story?: StoryInfo;
  fullText: string;
  videos: VideoInfo[];
  documents: DocumentRef[];
  /** How many pages were read (page buttons at the bottom of the task). */
  pages?: number;
  /** Page buttons seen on the page, even when the pages weren't walked. */
  pagesFound?: number;
  /** Signs of questions in the page (check buttons, "שאלה N" headings), to catch questions without a field. */
  questionMarkers?: number;
}

/** A frame snapshot after the background tagged it with its frame id. */
export interface TaggedSnapshot extends FrameSnapshot {
  frameId: number;
}

export interface Answer {
  question: string;
  part: string;
  answer: string;
  /** "<frameId>:<localId>" or null when no field matches. */
  field_id: string | null;
  /** For choice fields: the exact option label to pick. */
  option: string | null;
  /** The task-map item (question) this answer belongs to. */
  item?: string;
  /** What to do on the page (drag this, paste there…), for activities without a text field. */
  how?: string | null;
  /** For a table question: what goes in each empty cell. */
  cells?: TableCell[] | null;
  /** A matching activity (two lists of boxes): which box goes with which, by their exact texts. */
  matches?: { from: string; to: string }[] | null;
  /** Marking sentences in a text with a color legend: category button label + the exact text. */
  highlights?: { label: string; text: string }[] | null;
  /** Filled in by the extension: the table's cell texts, to show the answer as a table. */
  table?: string[][];
  /** Filled in by the extension from the page (not by Claude): the field's question and page. */
  questionText?: string;
  page?: number;
  section?: string;
}

export interface Source {
  title: string;
  url: string;
}

export interface SolveResult {
  answers: Answer[];
  sources: Source[];
  notes: string;
  model: string;
  searches: string[];
  /** Videos Gemini watched, and ones it couldn't. */
  videos: { url: string; ok: boolean; message?: string }[];
  /** Documents (PDF / Google Docs) that were read, and ones that couldn't be. */
  documents?: { title: string; url: string; ok: boolean; message?: string }[];
  /** Fields on the page that got no answer. */
  missing?: { field_id: string; context: string; page?: number; section?: string }[];
  /** Fields that got more than one answer. */
  duplicates?: string[];
  /** The unit / task topic in a line, then a sentence or two about it (from Claude). */
  topic?: string;
  /** How Claude understood the task: questions, their parts, helper prompts. */
  taskMap?: TaskMapItem[];
  /** Parts of questions that got no answer. */
  missingParts?: { item: string; number: string | null; label: string; asks: string; page?: number | null }[];
  /** Fields Claude says are not questions (name, class, an "+ idea" box), with the reason. */
  skipped?: { field_id: string; reason: string }[];
  /** "שאלה N" headings in the page text that got no answer (questions without a field). */
  missingText?: number[];
  /** The story came from an earlier page of the same task. */
  storyFromMemory?: boolean;
  /** More question signs in the page than fields found. */
  questionGap?: { markers: number; fields: number };
  /** Approximate cost in USD. */
  costUsd: number;
}

export interface FillItem {
  fieldId: string;
  value: string;
  option: string | null;
  /** Table question: write these cells instead of replacing the editor's text. */
  cells?: TableCell[] | null;
}

export interface FillOutcome {
  fieldId: string;
  ok: boolean;
  message?: string;
}

/** One item of the task map Claude writes before answering. */
export interface TaskMapItem {
  id: string;
  number: string | null;
  page: number | null;
  kind: 'question' | 'helper' | 'instruction';
  text: string;
  parts: { label: string; asks: string }[];
  field_ids: string[];
  belongs_to: string | null;
}

/** Key in the panel's "filled" map for an activity answer (no field). */
export const activityKey = (a: { question: string; part: string }) => `act:${a.question}|${a.part}`;
export const isActivity = (a: { matches?: unknown[] | null; highlights?: unknown[] | null }) => !!(a.matches?.length || a.highlights?.length);

/** A file the student added as the story (Story tab). */
export interface StoryFile {
  name: string;
  kind: 'text' | 'pdf' | 'image';
  text?: string;
  base64?: string;
  mime?: string;
  size: number;
}

export interface SolveRequest {
  mode: 'solve' | 'review';
  note: string;
  manualStory: string;
  screenshot: string | null;
  /** Answer only these fields ("complete the missing ones"). */
  onlyFields?: string[];
  /** Solve again even if this page was already solved. */
  force?: boolean;
  /** Answer only the fields the student hasn't filled yet. */
  onlyEmpty?: boolean;
  /** Files the student added as the story. */
  storyFiles?: StoryFile[];
  /** "Literary answer structure" is on for this task. */
  literary?: boolean;
  /** Questions in the text (by number) to answer now ("complete the missing"). */
  missingText?: number[];
  /** Parts of questions (task map) to answer now ("complete the missing"). */
  missingParts?: { item: string; number: string | null; label: string; asks: string }[];
  /** Set by the background: why only some fields are asked for. */
  onlyReason?: 'missing' | 'empty';
}

export interface ReviewItem {
  question: string;
  part: string;
  field_id: string | null;
  /** 0–100 */
  grade: number;
  correct: string;
  missing: string;
  improved: string;
  /** Filled in by the extension from the page: the question, the student's answer and the page. */
  questionText?: string;
  studentAnswer?: string;
  page?: number;
  section?: string;
}

export interface ReviewResult {
  items: ReviewItem[];
  overall: string;
  sources: Source[];
  model: string;
  searches: string[];
  costUsd: number;
}

/** One task in the history list. */
export interface TaskSummary {
  key: string;
  title: string;
  url: string;
  pages: number;
  answers: number;
  costUsd: number;
  updatedAt: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  /** Answers the assistant changed in this turn (shown as "updated" cards). */
  answers?: Answer[];
  costUsd?: number;
}

export type StepId = 'pages' | 'story' | 'videos' | 'search' | 'write';
export type StepState = 'wait' | 'run' | 'done' | 'pause' | 'fail' | 'skip';

/** Messages the background sends back on the solve port. */
export type PortMessage =
  | { type: 'status'; text: string }
  | { type: 'search'; query: string }
  | { type: 'thinking'; text: string }
  | { type: 'scan'; fields: number; story: boolean; frames: number; opener: boolean; videos: number; documents: number; pages: number }
  | { type: 'cached'; result: SolveResult; at: number }
  | { type: 'step'; id: StepId; state: StepState; label: string; meta?: string }
  | { type: 'chat-delta'; text: string }
  | { type: 'chat-done'; text: string; answers: Answer[]; costUsd: number; result: SolveResult | null }
  | { type: 'review'; review: ReviewResult }
  | { type: 'result'; result: SolveResult }
  | { type: 'error'; message: string };
