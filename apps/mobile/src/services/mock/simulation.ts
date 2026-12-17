import { ServiceError, type SimulationConfig } from '../../types/payroll.ts';
import type { StorageAdapter } from '../storage.ts';

const SIMULATION_KEY = 'simulation_config';

const DEFAULT_CONFIG: SimulationConfig = {
  offline: false,
  mode: 'normal',
};

export class SimulationController {
  private config: SimulationConfig;
  private readonly storage: StorageAdapter;
  private readonly loadingDelayMs: number;
  private readonly nowProvider: () => Date;

  constructor(
    storage: StorageAdapter,
    options?: { loadingDelayMs?: number; nowProvider?: () => Date },
  ) {
    this.storage = storage;
    this.loadingDelayMs = options?.loadingDelayMs ?? 900;
    this.nowProvider = options?.nowProvider ?? (() => new Date());
    this.config = this.loadConfig();
  }

  private loadConfig(): SimulationConfig {
    const raw = this.storage.getItem(SIMULATION_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    try {
      const parsed = JSON.parse(raw) as Partial<SimulationConfig>;
      return {
        offline: Boolean(parsed.offline),
        mode:
          parsed.mode === 'loading' ||
          parsed.mode === 'empty' ||
          parsed.mode === 'error'
            ? parsed.mode
            : 'normal',
      };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  getConfig(): SimulationConfig {
    return { ...this.config };
  }

  setConfig(next: Partial<SimulationConfig>): SimulationConfig {
    this.config = {
      ...this.config,
      ...next,
    };
    this.storage.setItem(SIMULATION_KEY, JSON.stringify(this.config));
    return this.getConfig();
  }

  reset(): SimulationConfig {
    this.config = { ...DEFAULT_CONFIG };
    this.storage.setItem(SIMULATION_KEY, JSON.stringify(this.config));
    return this.getConfig();
  }

  /**
   * Server timestamp stand-in. Services always use this instead of raw device clock.
   */
  getServerNow(): Date {
    return this.nowProvider();
  }

  async applySimulation(options?: { allowWhenOffline?: boolean }): Promise<void> {
    if (this.config.offline && !options?.allowWhenOffline) {
      throw new ServiceError(
        'OFFLINE',
        'Offline mode is active. Reconnect to sync with the payroll server.',
      );
    }

    if (this.config.mode === 'loading' && this.loadingDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.loadingDelayMs));
    }

    if (this.config.mode === 'error') {
      throw new ServiceError(
        'NETWORK_ERROR',
        'Simulated server error. Please try again.',
      );
    }
  }
}
