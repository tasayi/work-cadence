export type TaskStatus = 'pending' | 'done' | 'carried' | 'dropped';

export type SectionMode = 'weekly' | 'plan' | 'eod';

export type ViewId = 'planner' | 'eow' | 'analytics' | 'ai';

export type ThemeMode = 'light' | 'dark';

export interface ParsedLine {
  lineIndex: number;
  kind: 'blank' | 'project_header' | 'task' | 'note';
  rawLine: string;
  /** Cleaned display text without leading markdown bullet/checkbox prefix */
  text: string;
  status?: TaskStatus;
  project?: string;
  assignees?: string[];
}

export interface ParsedItem {
  id: string;
  lineIndex: number;
  rawLine: string;
  text: string;
  status: TaskStatus;
  project: string;
  assignees: string[];
  isAdHoc: boolean;
  source: SectionMode;
  weekKey: string;
  dateKey?: string;
}

export interface DayAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  caption?: string;
  addedAt: string;
}

export interface DayRecord {
  rawPlan: string;
  rawEod: string;
  rawNotes?: string;
  attachments?: DayAttachmentMeta[];
}

export interface WeekRecord {
  weekKey: string;
  rawWeeklyPlan: string;
  days: Record<string, DayRecord>;
  eowReviewedAt: string | null;
}

export interface AppSettings {
  showWeekend: boolean;
  theme: ThemeMode;
  workweekStart: 1;
}

export interface WorkspaceMeta {
  app: 'workPlanntrack';
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceData {
  schemaVersion: 1;
  meta: WorkspaceMeta;
  settings: AppSettings;
  weeks: Record<string, WeekRecord>;
}

export interface WptEnvelope {
  magic: 'WPT1';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  cipher: 'AES-256-GCM';
  iv: string;
  ciphertext: string;
}

export interface IsoWeekInfo {
  isoYear: number;
  weekNumber: number;
  weekKey: string;
}

export interface CalendarDayCell {
  dateKey: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  hasData: boolean;
}

export interface CalendarWeekRow {
  weekKey: string;
  weekNumber: number;
  isoYear: number;
  hasData: boolean;
  days: CalendarDayCell[];
}

export interface DayMetric {
  dateKey: string;
  weekday: string;
  shortDate: string;
  planned: number;
  done: number;
  pending: number;
  carried: number;
  dropped: number;
  adHocEod: number;
  completionPct: number;
}

export interface ProjectMetric {
  project: string;
  total: number;
  planned: number;
  done: number;
  pending: number;
  carried: number;
  dropped: number;
  adHoc: number;
  completionPct: number;
}

export interface AssigneeMetric {
  assignee: string;
  total: number;
  done: number;
  pending: number;
  carried: number;
  dropped: number;
  items: ParsedItem[];
}

export interface WeekAnalytics {
  weekKey: string;
  weeklyGoals: {
    total: number;
    done: number;
    pending: number;
    carried: number;
    dropped: number;
    completionPct: number;
  };
  totals: {
    planned: number;
    done: number;
    pending: number;
    carried: number;
    dropped: number;
    adHocEod: number;
    completionPct: number;
    activeProjects: number;
  };
  days: DayMetric[];
  projects: ProjectMetric[];
  assignees: AssigneeMetric[];
}

export interface EowReviewItem {
  item: ParsedItem;
  label: string;
}

export interface EowReviewSnapshot {
  weekKey: string;
  nextWeekKey: string;
  completedWeekly: ParsedItem[];
  completedPlanned: ParsedItem[];
  completedAdHoc: ParsedItem[];
  remainingWeekly: ParsedItem[];
  remainingDaily: ParsedItem[];
  carriedAlready: ParsedItem[];
}
