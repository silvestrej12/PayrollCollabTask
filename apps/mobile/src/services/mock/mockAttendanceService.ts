import {
  ServiceError,
  type AttendanceRecord,
  type AttendanceScanResult,
  type ScanPayload,
} from '../../types/payroll.ts';
import type { AttendanceService } from '../interfaces.ts';
import type { StorageAdapter } from '../storage.ts';
import { formatDateKey, formatMonthKey } from './mockData.ts';
import {
  loadStoredMonthRecords,
  saveStoredMonthRecords,
} from './mockRecordsService.ts';
import type { SimulationController } from './simulation.ts';

export class MockAttendanceService implements AttendanceService {
  private readonly storage: StorageAdapter;
  private readonly simulation: SimulationController;

  constructor(storage: StorageAdapter, simulation: SimulationController) {
    this.storage = storage;
    this.simulation = simulation;
  }

  async getTodayStatus(): Promise<{
    serverTimestamp: string;
    record: AttendanceRecord | null;
  }> {
    await this.simulation.applySimulation();
    const serverNow = this.simulation.getServerNow();
    if (this.simulation.getConfig().mode === 'empty') {
      return {
        serverTimestamp: serverNow.toISOString(),
        record: null,
      };
    }

    const monthKey = formatMonthKey(serverNow);
    const todayKey = formatDateKey(serverNow);
    const records = loadStoredMonthRecords(this.storage, monthKey, serverNow);
    const existing = records.find((r) => r.date === todayKey) ?? null;

    return {
      serverTimestamp: serverNow.toISOString(),
      record: existing,
    };
  }

  async scanQr(payload: ScanPayload): Promise<AttendanceScanResult> {
    await this.simulation.applySimulation();

    if (!payload.siteId?.trim() || !payload.token?.trim() || !payload.expiresAt?.trim()) {
      throw new ServiceError(
        'INVALID_QR',
        'Invalid QR payload. Missing siteId, token, or expiresAt.',
      );
    }

    const expiresMs = Date.parse(payload.expiresAt);
    if (Number.isNaN(expiresMs)) {
      throw new ServiceError(
        'INVALID_QR',
        'Invalid QR expiration timestamp.',
      );
    }

    // Server timestamp is the source of truth for expiration and attendance time.
    const serverNow = this.simulation.getServerNow();
    const serverNowIso = serverNow.toISOString();

    if (expiresMs <= serverNow.getTime()) {
      throw new ServiceError(
        'EXPIRED_QR',
        'This QR code has expired. Please scan a fresh code from the branch kiosk.',
      );
    }

    const monthKey = formatMonthKey(serverNow);
    const todayKey = formatDateKey(serverNow);
    const records = loadStoredMonthRecords(this.storage, monthKey, serverNow);
    const existingIdx = records.findIndex((r) => r.date === todayKey);

    let action: 'clock_in' | 'clock_out' = 'clock_in';
    let updatedRecord: AttendanceRecord;

    if (existingIdx === -1 || !records[existingIdx].timeIn) {
      updatedRecord = {
        date: todayKey,
        status: 'present',
        timeIn: serverNowIso,
        timeOut: null,
      };
      if (existingIdx === -1) {
        records.push(updatedRecord);
      } else {
        records[existingIdx] = updatedRecord;
      }
    } else {
      action = 'clock_out';
      updatedRecord = {
        ...records[existingIdx],
        status: 'present',
        timeOut: serverNowIso,
      };
      records[existingIdx] = updatedRecord;
    }

    records.sort((a, b) => a.date.localeCompare(b.date));
    saveStoredMonthRecords(this.storage, monthKey, records);

    return {
      accepted: true,
      action,
      serverTimestamp: serverNowIso,
      record: updatedRecord,
      message:
        action === 'clock_in'
          ? `Clocked in at ${payload.siteId}.`
          : `Clocked out at ${payload.siteId}.`,
    };
  }
}
