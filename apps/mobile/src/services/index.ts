import type { MobileServices } from './interfaces.ts';
import {
  createBrowserSecureStorage,
  createBrowserStorage,
  type SecureStorageAdapter,
  type StorageAdapter,
} from './storage.ts';
import { MockAttendanceService } from './mock/mockAttendanceService.ts';
import {
  MockRecordsService,
  resetAllMockRecords,
} from './mock/mockRecordsService.ts';
import { MockTotpService } from './mock/mockTotpService.ts';
import { SimulationController } from './mock/simulation.ts';

export interface MockServiceBundle {
  services: MobileServices;
  simulation: SimulationController;
  resetAllData: () => Promise<void>;
}

export function createMockServiceBundle(options?: {
  storage?: StorageAdapter;
  secureStorage?: SecureStorageAdapter;
  loadingDelayMs?: number;
  nowProvider?: () => Date;
}): MockServiceBundle {
  const storage = options?.storage ?? createBrowserStorage();
  const secureStorage = options?.secureStorage ?? createBrowserSecureStorage();
  const simulation = new SimulationController(storage, {
    loadingDelayMs: options?.loadingDelayMs,
    nowProvider: options?.nowProvider,
  });

  const totp = new MockTotpService(secureStorage, simulation);
  const attendance = new MockAttendanceService(storage, simulation);
  const records = new MockRecordsService(storage, simulation);

  return {
    services: { totp, attendance, records },
    simulation,
    async resetAllData() {
      resetAllMockRecords(storage);
      await totp.clearEnrollment();
      simulation.reset();
    },
  };
}
