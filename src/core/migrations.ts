import type { DayAttachmentMeta, DayRecord, WeekRecord, WorkspaceData } from './types';

export const CURRENT_SCHEMA_VERSION = 1;

export function createEmptyWorkspace(nowIso: string = new Date().toISOString()): WorkspaceData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: {
      app: 'workPlanntrack',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    settings: {
      showWeekend: false,
      theme: 'light',
      workweekStart: 1,
    },
    weeks: {},
  };
}

export function createEmptyWeek(weekKey: string): WeekRecord {
  return {
    weekKey,
    rawWeeklyPlan: '',
    days: {},
    eowReviewedAt: null,
  };
}

export function ensureWeek(data: WorkspaceData, weekKey: string): WeekRecord {
  if (!data.weeks[weekKey]) {
    data.weeks[weekKey] = createEmptyWeek(weekKey);
  }
  return data.weeks[weekKey];
}

export function ensureDay(data: WorkspaceData, weekKey: string, dateKey: string) {
  const week = ensureWeek(data, weekKey);
  if (!week.days[dateKey]) {
    week.days[dateKey] = { rawPlan: '', rawEod: '', rawNotes: '', attachments: [] };
  }
  return week.days[dateKey];
}

export function migrateWorkspace(raw: unknown): WorkspaceData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Corrupted workspace payload: expected an object');
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 0;

  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported workspace schemaVersion ${version} (this app supports up to ${CURRENT_SCHEMA_VERSION})`,
    );
  }

  const now = new Date().toISOString();
  const base = createEmptyWorkspace(now);

  const meta = (obj.meta && typeof obj.meta === 'object' ? obj.meta : {}) as Record<string, unknown>;
  const settings = (obj.settings && typeof obj.settings === 'object'
    ? obj.settings
    : {}) as Record<string, unknown>;
  const weeksRaw = (obj.weeks && typeof obj.weeks === 'object' ? obj.weeks : {}) as Record<
    string,
    unknown
  >;

  const weeks: Record<string, WeekRecord> = {};
  for (const [weekKey, value] of Object.entries(weeksRaw)) {
    if (!value || typeof value !== 'object') continue;
    const w = value as Record<string, unknown>;
    const daysRaw = (w.days && typeof w.days === 'object' ? w.days : {}) as Record<string, unknown>;
    const days: Record<string, DayRecord> = {};
    for (const [dk, dv] of Object.entries(daysRaw)) {
      if (!dv || typeof dv !== 'object') continue;
      const d = dv as Record<string, unknown>;
      const rawAtts = Array.isArray(d.attachments) ? d.attachments : [];
      const attachments: DayAttachmentMeta[] = [];
      for (const item of rawAtts) {
        if (!item || typeof item !== 'object') continue;
        const a = item as Record<string, unknown>;
        if (typeof a.id !== 'string' || typeof a.name !== 'string') continue;
        attachments.push({
          id: a.id,
          name: a.name,
          mimeType: typeof a.mimeType === 'string' ? a.mimeType : 'application/octet-stream',
          sizeBytes: typeof a.sizeBytes === 'number' && Number.isFinite(a.sizeBytes) ? a.sizeBytes : 0,
          ...(typeof a.caption === 'string' && a.caption ? { caption: a.caption } : {}),
          addedAt: typeof a.addedAt === 'string' ? a.addedAt : now,
        });
      }
      days[dk] = {
        rawPlan: typeof d.rawPlan === 'string' ? d.rawPlan : '',
        rawEod: typeof d.rawEod === 'string' ? d.rawEod : '',
        ...(typeof d.rawNotes === 'string' && d.rawNotes ? { rawNotes: d.rawNotes } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      };
    }
    weeks[weekKey] = {
      weekKey,
      rawWeeklyPlan: typeof w.rawWeeklyPlan === 'string' ? w.rawWeeklyPlan : '',
      days,
      eowReviewedAt: typeof w.eowReviewedAt === 'string' ? w.eowReviewedAt : null,
    };
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: {
      app: 'workPlanntrack',
      createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : base.meta.createdAt,
      updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : base.meta.updatedAt,
    },
    settings: {
      showWeekend: typeof settings.showWeekend === 'boolean' ? settings.showWeekend : false,
      theme: settings.theme === 'dark' ? 'dark' : 'light',
      workweekStart: 1,
    },
    weeks,
  };
}
