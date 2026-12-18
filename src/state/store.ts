import { getIsoWeekInfo, getTodayDateKey, getWeekDates, shiftWeekKey } from '../core/calendar';
import { DEFAULT_PBKDF2_ITERATIONS, decryptWorkspace, encryptWorkspace } from '../core/crypto';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../core/migrations';
import { parseQuickImport, setLineStatus } from '../core/parser';
import {
  applyEowCarryForward,
  carryForwardAllPendingForDay,
  carryForwardDailyItem,
  carryForwardWeeklyItem,
  type EowCarryEntry,
} from '../core/rollover';
import type { TaskStatus, ViewId, WorkspaceData } from '../core/types';
import {
  writeToFileHandle,
  type MinimalFileHandle,
} from '../storage/fileAdapter';
import {
  clearEncryptedBuffer,
  clearStoredFileHandle,
  loadEncryptedBuffer,
  loadStoredFileHandle,
  saveEncryptedBuffer,
  saveStoredFileHandle,
} from '../storage/idbBuffer';

export interface PersistenceDriver {
  saveBuffer(envelopeText: string): Promise<void>;
  loadBuffer(): Promise<string | null>;
  clearBuffer(): Promise<void>;
  saveHandle(handle: MinimalFileHandle, name: string): Promise<void>;
  loadHandle(): Promise<{ handle: MinimalFileHandle; name: string } | null>;
  clearHandle(): Promise<void>;
  writeHandle(handle: MinimalFileHandle, contents: string, requestIfNeeded: boolean): Promise<boolean>;
  iterations: number;
}

export const defaultPersistenceDriver: PersistenceDriver = {
  saveBuffer: saveEncryptedBuffer,
  loadBuffer: loadEncryptedBuffer,
  clearBuffer: clearEncryptedBuffer,
  saveHandle: (handle, name) => saveStoredFileHandle(handle, name),
  loadHandle: async () => {
    const res = await loadStoredFileHandle();
    if (!res) return null;
    return { handle: res.handle as MinimalFileHandle, name: res.name };
  },
  clearHandle: clearStoredFileHandle,
  writeHandle: writeToFileHandle,
  iterations: DEFAULT_PBKDF2_ITERATIONS,
};

export interface ToastMessage {
  message: string;
  kind: 'info' | 'success' | 'error';
}

export interface AppState {
  initialized: boolean;
  unlocked: boolean;
  data: WorkspaceData | null;
  activeWeekKey: string;
  activeView: ViewId;
  expandedDays: Set<string>;
  sectionModes: Record<string, 'edit' | 'checklist'>;
  selectedWeeklyProject: string;
  selectedPlanProjectByDay: Record<string, string>;
  linkedFileName: string | null;
  hasEncryptedBuffer: boolean;
  dirty: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  lastSavedAt: string | null;
  lastError: string | null;
  toast: ToastMessage | null;
  calendarOpen: boolean;
  quickImportOpen: boolean;
}

type Listener = (state: AppState) => void;

export class PlannerStore {
  private state: AppState;
  private passphrase: string | null = null;
  private fileHandle: MinimalFileHandle | null = null;
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private driver: PersistenceDriver;

  constructor(driver: PersistenceDriver = defaultPersistenceDriver, todayKey = getTodayDateKey()) {
    const weekInfo = getIsoWeekInfo(todayKey);
    this.driver = driver;
    this.state = {
      initialized: false,
      unlocked: false,
      data: null,
      activeWeekKey: weekInfo.weekKey,
      activeView: 'planner',
      expandedDays: new Set([todayKey]),
      sectionModes: {},
      selectedWeeklyProject: 'weekly',
      selectedPlanProjectByDay: {},
      linkedFileName: null,
      hasEncryptedBuffer: false,
      dirty: false,
      saveState: 'idle',
      lastSavedAt: null,
      lastError: null,
      toast: null,
      calendarOpen: false,
      quickImportOpen: false,
    };
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  showToast(message: string, kind: ToastMessage['kind'] = 'info'): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.state = { ...this.state, toast: { message, kind } };
    this.emit();
    this.toastTimer = setTimeout(() => {
      this.state = { ...this.state, toast: null };
      this.emit();
    }, 3200);
  }

  async init(): Promise<void> {
    const buf = await this.driver.loadBuffer();
    const storedHandle = await this.driver.loadHandle();
    if (storedHandle) {
      this.fileHandle = storedHandle.handle;
    }
    this.state = {
      ...this.state,
      initialized: true,
      hasEncryptedBuffer: Boolean(buf),
      linkedFileName: storedHandle?.name ?? null,
    };
    this.emit();
  }

  async createWorkspace(passphrase: string, handle?: MinimalFileHandle | null): Promise<void> {
    const data = createEmptyWorkspace();
    ensureWeek(data, this.state.activeWeekKey);
    this.passphrase = passphrase;
    if (handle) {
      this.fileHandle = handle;
      await this.driver.saveHandle(handle, handle.name);
    }
    const envelope = await encryptWorkspace(data, passphrase, this.driver.iterations);
    await this.driver.saveBuffer(envelope);
    let wroteFile = false;
    if (this.fileHandle) {
      wroteFile = await this.driver.writeHandle(this.fileHandle, envelope, true);
    }
    this.state = {
      ...this.state,
      unlocked: true,
      data,
      hasEncryptedBuffer: true,
      linkedFileName: this.fileHandle?.name ?? null,
      dirty: false,
      saveState: 'saved',
      lastSavedAt: new Date().toISOString(),
      lastError: null,
    };
    this.emit();
    this.showToast(
      wroteFile ? `Encrypted workspace created & linked to ${this.fileHandle!.name}` : 'Encrypted workspace created',
      'success',
    );
  }

  async unlockFromBuffer(passphrase: string): Promise<void> {
    const buf = await this.driver.loadBuffer();
    if (!buf) {
      throw new Error('No local encrypted workspace found. Create a new one or open a .wpt file.');
    }
    const data = await decryptWorkspace(buf, passphrase);
    this.passphrase = passphrase;
    this.state = {
      ...this.state,
      unlocked: true,
      data,
      sectionModes: {},
      selectedWeeklyProject: 'weekly',
      selectedPlanProjectByDay: {},
      dirty: false,
      saveState: 'saved',
      lastError: null,
    };
    this.syncDefaultExpandedDay();
    this.emit();
  }

  async openEnvelopeText(
    envelopeText: string,
    passphrase: string,
    fileName?: string | null,
    handle?: MinimalFileHandle | null,
  ): Promise<void> {
    const data = await decryptWorkspace(envelopeText, passphrase);
    this.passphrase = passphrase;
    await this.driver.saveBuffer(envelopeText);
    if (handle && fileName) {
      this.fileHandle = handle;
      await this.driver.saveHandle(handle, fileName);
    }
    this.state = {
      ...this.state,
      unlocked: true,
      data,
      sectionModes: {},
      selectedWeeklyProject: 'weekly',
      selectedPlanProjectByDay: {},
      hasEncryptedBuffer: true,
      linkedFileName: fileName ?? this.state.linkedFileName,
      dirty: false,
      saveState: 'saved',
      lastSavedAt: new Date().toISOString(),
      lastError: null,
    };
    this.syncDefaultExpandedDay();
    this.emit();
    this.showToast(`Opened ${fileName ?? 'workspace'}`, 'success');
  }

  async attachFileHandle(handle: MinimalFileHandle): Promise<void> {
    this.fileHandle = handle;
    await this.driver.saveHandle(handle, handle.name);
    this.state = { ...this.state, linkedFileName: handle.name };
    this.emit();
    if (this.state.unlocked && this.state.data && this.passphrase) {
      await this.saveNow(true);
    }
  }

  async detachFileHandle(): Promise<void> {
    this.fileHandle = null;
    await this.driver.clearHandle();
    this.state = { ...this.state, linkedFileName: null };
    this.emit();
  }

  async lock(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.state.dirty && this.state.data && this.passphrase) {
      await this.saveNow(false);
    }
    this.passphrase = null;
    this.state = {
      ...this.state,
      unlocked: false,
      data: null,
      sectionModes: {},
      selectedWeeklyProject: 'weekly',
      selectedPlanProjectByDay: {},
      dirty: false,
      calendarOpen: false,
      quickImportOpen: false,
    };
    this.emit();
  }

  async resetLocalWorkspace(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.passphrase = null;
    this.fileHandle = null;
    await this.driver.clearBuffer();
    await this.driver.clearHandle();
    this.state = {
      ...this.state,
      unlocked: false,
      data: null,
      hasEncryptedBuffer: false,
      linkedFileName: null,
      dirty: false,
      saveState: 'idle',
    };
    this.emit();
  }

  async changePassphrase(newPassphrase: string): Promise<void> {
    if (!this.state.data) throw new Error('Workspace is locked.');
    if (!newPassphrase || newPassphrase.length < 4) {
      throw new Error('Passphrase must be at least 4 characters.');
    }
    this.passphrase = newPassphrase;
    await this.saveNow(true);
    this.showToast('Passphrase updated and file re-encrypted.', 'success');
  }

  async exportEnvelopeText(): Promise<string> {
    if (!this.state.data || !this.passphrase) {
      throw new Error('Workspace is locked.');
    }
    return encryptWorkspace(this.state.data, this.passphrase, this.driver.iterations);
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void this.saveNow(false, true);
    }, 1200);
  }

  async saveNow(requestPermission = false, silent = false): Promise<boolean> {
    const data = this.state.data;
    const passphrase = this.passphrase;
    if (!data || !passphrase) return false;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }

    const hadError = Boolean(this.state.lastError) || this.state.saveState === 'error';
    this.state = { ...this.state, saveState: 'saving', lastError: null };
    if (!silent) {
      this.emit();
    }

    try {
      const envelope = await encryptWorkspace(data, passphrase, this.driver.iterations);
      await this.driver.saveBuffer(envelope);
      let fileSaved = true;
      if (this.fileHandle) {
        fileSaved = await this.driver.writeHandle(this.fileHandle, envelope, requestPermission);
      }
      const nextError = fileSaved
        ? null
        : 'Saved to local browser buffer. Click "Save to File" to re-authorize linked .wpt file.';
      this.state = {
        ...this.state,
        dirty: false,
        hasEncryptedBuffer: true,
        saveState: 'saved',
        lastSavedAt: new Date().toISOString(),
        lastError: nextError,
      };
      if (!silent || hadError || Boolean(nextError)) {
        this.emit();
      }
      return fileSaved;
    } catch (err) {
      this.state = {
        ...this.state,
        saveState: 'error',
        lastError: (err as Error).message,
      };
      this.emit();
      return false;
    }
  }

  private mutateData(updater: (data: WorkspaceData) => WorkspaceData): void {
    if (!this.state.data) return;
    const next = updater(this.state.data);
    next.meta.updatedAt = new Date().toISOString();
    this.state = { ...this.state, data: next, dirty: true, saveState: 'idle' };
    this.emit();
    this.scheduleSave();
  }

  private syncDefaultExpandedDay(): void {
    const weekDates = getWeekDates(this.state.activeWeekKey, true);
    const today = getTodayDateKey();
    const defaultDay = weekDates.includes(today) ? today : weekDates[0];
    this.state = { ...this.state, expandedDays: new Set([defaultDay]) };
  }

  setView(view: ViewId): void {
    this.state = { ...this.state, activeView: view, calendarOpen: false };
    this.emit();
  }

  setCalendarOpen(open: boolean): void {
    this.state = { ...this.state, calendarOpen: open };
    this.emit();
  }

  setQuickImportOpen(open: boolean): void {
    this.state = { ...this.state, quickImportOpen: open };
    this.emit();
  }

  setWeek(weekKey: string, focusDateKey?: string): void {
    const weekDates = getWeekDates(weekKey, true);
    const today = getTodayDateKey();
    const expanded = focusDateKey ?? (weekDates.includes(today) ? today : weekDates[0]);
    this.state = {
      ...this.state,
      activeWeekKey: weekKey,
      expandedDays: new Set([expanded]),
      calendarOpen: false,
    };
    this.emit();
  }

  shiftWeek(deltaWeeks: number): void {
    this.setWeek(shiftWeekKey(this.state.activeWeekKey, deltaWeeks));
  }

  jumpToToday(): void {
    const today = getTodayDateKey();
    const weekKey = getIsoWeekInfo(today).weekKey;
    this.setWeek(weekKey, today);
  }

  toggleDayExpanded(dateKey: string): void {
    const next = new Set(this.state.expandedDays);
    if (next.has(dateKey)) next.delete(dateKey);
    else next.add(dateKey);
    this.state = { ...this.state, expandedDays: next };
    this.emit();
  }

  setAllDaysExpanded(expanded: boolean): void {
    const dates = getWeekDates(this.state.activeWeekKey, this.state.data?.settings.showWeekend ?? false);
    this.state = { ...this.state, expandedDays: expanded ? new Set(dates) : new Set() };
    this.emit();
  }

  getSectionMode(sectionId: string, rawText: string): 'edit' | 'checklist' {
    const explicit = this.state.sectionModes[sectionId];
    if (explicit) return explicit;
    return rawText.trim() ? 'checklist' : 'edit';
  }

  private lockSectionModeIfUnset(sectionId: string, previousRawText: string): void {
    if (!this.state.sectionModes[sectionId]) {
      this.state = {
        ...this.state,
        sectionModes: {
          ...this.state.sectionModes,
          [sectionId]: previousRawText.trim() ? 'checklist' : 'edit',
        },
      };
    }
  }

  setSectionMode(sectionId: string, mode: 'edit' | 'checklist'): void {
    this.state = {
      ...this.state,
      sectionModes: { ...this.state.sectionModes, [sectionId]: mode },
    };
    this.emit();
  }

  getSelectedWeeklyProject(): string {
    return this.state.selectedWeeklyProject;
  }

  setSelectedWeeklyProject(project: string): void {
    this.state = { ...this.state, selectedWeeklyProject: project };
    this.emit();
  }

  getSelectedPlanProject(dateKey: string): string {
    return this.state.selectedPlanProjectByDay[dateKey] ?? 'general';
  }

  setSelectedPlanProject(dateKey: string, project: string): void {
    this.state = {
      ...this.state,
      selectedPlanProjectByDay: { ...this.state.selectedPlanProjectByDay, [dateKey]: project },
    };
    this.emit();
  }

  updateWeeklyPlan(rawText: string): void {
    const wk = this.state.activeWeekKey;
    const prevRaw = this.state.data?.weeks[wk]?.rawWeeklyPlan ?? '';
    this.lockSectionModeIfUnset(`weekly:${wk}`, prevRaw);
    this.mutateData((data) => {
      const week = ensureWeek(data, wk);
      week.rawWeeklyPlan = rawText;
      return { ...data };
    });
  }

  updateDaySection(dateKey: string, field: 'rawPlan' | 'rawEod', rawText: string): void {
    const wk = this.state.activeWeekKey;
    const prevRaw = this.state.data?.weeks[wk]?.days[dateKey]?.[field] ?? '';
    const sectionPrefix = field === 'rawPlan' ? 'plan' : 'eod';
    this.lockSectionModeIfUnset(`${sectionPrefix}:${dateKey}`, prevRaw);
    this.mutateData((data) => {
      const day = ensureDay(data, wk, dateKey);
      day[field] = rawText;
      return { ...data };
    });
  }

  setWeeklyItemStatus(lineIndex: number, status: TaskStatus): void {
    const wk = this.state.activeWeekKey;
    this.mutateData((data) => {
      const week = ensureWeek(data, wk);
      week.rawWeeklyPlan = setLineStatus(week.rawWeeklyPlan, lineIndex, status, 'weekly');
      return { ...data };
    });
  }

  setDayItemStatus(dateKey: string, field: 'rawPlan' | 'rawEod', lineIndex: number, status: TaskStatus): void {
    const wk = this.state.activeWeekKey;
    const mode = field === 'rawPlan' ? 'plan' : 'eod';
    this.mutateData((data) => {
      const day = ensureDay(data, wk, dateKey);
      day[field] = setLineStatus(day[field], lineIndex, status, mode);
      return { ...data };
    });
  }

  carryWeeklyItem(lineIndex: number): void {
    if (!this.state.data) return;
    const res = carryForwardWeeklyItem(this.state.data, this.state.activeWeekKey, lineIndex);
    if (!res.carried) return;
    this.mutateData(() => res.data);
    this.showToast(`Carried forward to ${res.targetWeekKey}`, 'success');
  }

  carryDailyItem(dateKey: string, lineIndex: number): void {
    if (!this.state.data) return;
    const res = carryForwardDailyItem(
      this.state.data,
      this.state.activeWeekKey,
      dateKey,
      lineIndex,
      this.state.data.settings.showWeekend,
    );
    if (!res.carried) return;
    this.mutateData(() => res.data);
    this.showToast(`Carried forward to ${res.targetDateKey}`, 'success');
  }

  carryAllPendingForDay(dateKey: string): void {
    if (!this.state.data) return;
    const res = carryForwardAllPendingForDay(
      this.state.data,
      this.state.activeWeekKey,
      dateKey,
      this.state.data.settings.showWeekend,
    );
    if (res.carriedCount === 0) {
      this.showToast('No pending items to carry forward.', 'info');
      return;
    }
    this.mutateData(() => res.data);
    this.showToast(`Carried ${res.carriedCount} item(s) to ${res.targetDateKey}`, 'success');
  }

  applyEowCarry(entries: EowCarryEntry[]): void {
    if (!this.state.data) return;
    const res = applyEowCarryForward(this.state.data, this.state.activeWeekKey, entries);
    this.mutateData(() => res.data);
    this.showToast(
      res.carriedCount > 0
        ? `EOW complete: carried ${res.carriedCount} item(s) into ${res.nextWeekKey}`
        : `EOW review marked complete for ${this.state.activeWeekKey}`,
      'success',
    );
  }

  applyQuickImport(rawPaste: string): void {
    if (!this.state.data) return;
    const parsed = parseQuickImport(rawPaste, this.state.activeWeekKey);
    const targetWeek = parsed.targetWeekKey;
    this.mutateData((data) => {
      const week = ensureWeek(data, targetWeek);
      if (parsed.rawWeeklyPlan.trim()) {
        week.rawWeeklyPlan = week.rawWeeklyPlan.trim()
          ? `${week.rawWeeklyPlan.trim()}\n${parsed.rawWeeklyPlan}`
          : parsed.rawWeeklyPlan;
      }
      for (const [dateKey, dayData] of Object.entries(parsed.days)) {
        const day = ensureDay(data, targetWeek, dateKey);
        if (dayData.rawPlan.trim()) {
          day.rawPlan = day.rawPlan.trim()
            ? `${day.rawPlan.trim()}\n${dayData.rawPlan}`
            : dayData.rawPlan;
        }
        if (dayData.rawEod.trim()) {
          day.rawEod = day.rawEod.trim()
            ? `${day.rawEod.trim()}\n${dayData.rawEod}`
            : dayData.rawEod;
        }
      }
      return { ...data };
    });

    const importedModes: Record<string, 'edit' | 'checklist'> = { ...this.state.sectionModes };
    if (parsed.rawWeeklyPlan.trim()) importedModes[`weekly:${targetWeek}`] = 'checklist';
    for (const [dateKey, dayData] of Object.entries(parsed.days)) {
      if (dayData.rawPlan.trim()) importedModes[`plan:${dateKey}`] = 'checklist';
      if (dayData.rawEod.trim()) importedModes[`eod:${dateKey}`] = 'checklist';
    }

    const firstDay = Object.keys(parsed.days).sort()[0];
    this.state = {
      ...this.state,
      activeWeekKey: targetWeek,
      sectionModes: importedModes,
      quickImportOpen: false,
      expandedDays: firstDay ? new Set([firstDay]) : this.state.expandedDays,
    };
    this.emit();
    this.showToast(`Imported notes into ${targetWeek}`, 'success');
  }

  toggleWeekend(): void {
    this.mutateData((data) => ({
      ...data,
      settings: { ...data.settings, showWeekend: !data.settings.showWeekend },
    }));
  }

  toggleTheme(): void {
    this.mutateData((data) => ({
      ...data,
      settings: {
        ...data.settings,
        theme: data.settings.theme === 'dark' ? 'light' : 'dark',
      },
    }));
  }
}
