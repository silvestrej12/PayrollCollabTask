import type {
  AttendanceRecord,
  MonthlyAttendanceResult,
} from '../../types/payroll.ts';
import type { RecordsService } from '../interfaces.ts';
import type { StorageAdapter } from '../storage.ts';
import {
  formatMonthKey,
  generateRealisticMonthRecords,
  getHolidaysForMonth,
} from './mockData.ts';
import type { SimulationController } from './simulation.ts';

const MONTH_KEY_PREFIX = 'attendance_month:';
const TRACKED_MONTHS_KEY = 'tracked_months';

export function getMonthStorageKey(month: string): string {
  return `${MONTH_KEY_PREFIX}${month}`;
}

export function loadStoredMonthRecords(
  storage: StorageAdapter,
  month: string,
  serverNow: Date,
): AttendanceRecord[] {
  const raw = storage.getItem(getMonthStorageKey(month));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as AttendanceRecord[];
      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // Fall through to regenerate realistic mock data.
    }
  }

  const { records } = generateRealisticMonthRecords(month, serverNow);
  saveStoredMonthRecords(storage, month, records);
  return records;
}

export function saveStoredMonthRecords(
  storage: StorageAdapter,
  month: string,
  records: AttendanceRecord[],
): void {
  storage.setItem(getMonthStorageKey(month), JSON.stringify(records));
  const trackedRaw = storage.getItem(TRACKED_MONTHS_KEY);
  const tracked = trackedRaw ? (JSON.parse(trackedRaw) as string[]) : [];
  if (!tracked.includes(month)) {
    tracked.push(month);
    storage.setItem(TRACKED_MONTHS_KEY, JSON.stringify(tracked));
  }
}

export function resetAllMockRecords(storage: StorageAdapter): void {
  const trackedRaw = storage.getItem(TRACKED_MONTHS_KEY);
  if (trackedRaw) {
    try {
      const tracked = JSON.parse(trackedRaw) as string[];
      for (const month of tracked) {
        storage.removeItem(getMonthStorageKey(month));
      }
    } catch {
      // Ignore malformed tracked list.
    }
  }
  storage.removeItem(TRACKED_MONTHS_KEY);
}

export class MockRecordsService implements RecordsService {
  private readonly storage: StorageAdapter;
  private readonly simulation: SimulationController;

  constructor(storage: StorageAdapter, simulation: SimulationController) {
    this.storage = storage;
    this.simulation = simulation;
  }

  async getMonthlyAttendance(month: string): Promise<MonthlyAttendanceResult> {
    await this.simulation.applySimulation();

    const serverNow = this.simulation.getServerNow();
    const targetMonth = /^\d{4}-\d{2}$/.test(month)
      ? month
      : formatMonthKey(serverNow);

    if (this.simulation.getConfig().mode === 'empty') {
      return {
        month: targetMonth,
        serverTimestamp: serverNow.toISOString(),
        records: [],
        holidays: getHolidaysForMonth(targetMonth),
      };
    }

    const records = loadStoredMonthRecords(this.storage, targetMonth, serverNow);
    return {
      month: targetMonth,
      serverTimestamp: serverNow.toISOString(),
      records,
      holidays: getHolidaysForMonth(targetMonth),
    };
  }
}
