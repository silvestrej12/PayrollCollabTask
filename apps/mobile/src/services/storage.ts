export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Seam for platform secure storage (Keychain / Keystore on native).
 * Never hardcode secrets; all TOTP secrets and tokens flow through this adapter.
 */
export interface SecureStorageAdapter {
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

const NAMESPACE = 'paylo_mobile_v1:';

export function createBrowserStorage(backing?: Storage): StorageAdapter {
  const memory = new Map<string, string>();
  const resolvedBacking =
    backing ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : undefined);

  return {
    getItem(key: string): string | null {
      const fullKey = `${NAMESPACE}${key}`;
      if (memory.has(fullKey)) {
        return memory.get(fullKey) ?? null;
      }
      try {
        const value = resolvedBacking?.getItem(fullKey) ?? null;
        if (value !== null) {
          memory.set(fullKey, value);
        }
        return value;
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      const fullKey = `${NAMESPACE}${key}`;
      memory.set(fullKey, value);
      try {
        resolvedBacking?.setItem(fullKey, value);
      } catch {
        // Ignore quota/private-mode errors; in-memory copy remains active.
      }
    },
    removeItem(key: string): void {
      const fullKey = `${NAMESPACE}${key}`;
      memory.delete(fullKey);
      try {
        resolvedBacking?.removeItem(fullKey);
      } catch {
        // Ignore storage errors.
      }
    },
  };
}

export function createBrowserSecureStorage(
  backing?: Storage,
): SecureStorageAdapter {
  const memory = new Map<string, string>();
  const resolvedBacking =
    backing ??
    (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined'
      ? window.sessionStorage
      : undefined);

  return {
    async getSecret(key: string): Promise<string | null> {
      const fullKey = `${NAMESPACE}sec:${key}`;
      if (memory.has(fullKey)) {
        return memory.get(fullKey) ?? null;
      }
      try {
        const value = resolvedBacking?.getItem(fullKey) ?? null;
        if (value !== null) {
          memory.set(fullKey, value);
        }
        return value;
      } catch {
        return null;
      }
    },
    async setSecret(key: string, value: string): Promise<void> {
      const fullKey = `${NAMESPACE}sec:${key}`;
      memory.set(fullKey, value);
      try {
        resolvedBacking?.setItem(fullKey, value);
      } catch {
        // Ignore storage errors; in-memory copy remains active.
      }
    },
    async deleteSecret(key: string): Promise<void> {
      const fullKey = `${NAMESPACE}sec:${key}`;
      memory.delete(fullKey);
      try {
        resolvedBacking?.removeItem(fullKey);
      } catch {
        // Ignore storage errors.
      }
    },
  };
}
