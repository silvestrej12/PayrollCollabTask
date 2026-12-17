import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createMockServiceBundle } from '../services/index.ts';
import type { MobileServices } from '../services/interfaces.ts';
import type { SimulationConfig } from '../types/payroll.ts';

interface ServicesContextValue {
  services: MobileServices;
  simulationConfig: SimulationConfig;
  updateSimulation: (next: Partial<SimulationConfig>) => void;
  resetAllData: () => Promise<void>;
  dataVersion: number;
}

const ServicesContext = createContext<ServicesContextValue | null>(null);

export function ServicesProvider({ children }: { children: ReactNode }) {
  const bundle = useMemo(() => createMockServiceBundle(), []);
  const [simulationConfig, setSimulationConfig] = useState<SimulationConfig>(
    () => bundle.simulation.getConfig(),
  );
  const [dataVersion, setDataVersion] = useState(0);

  const updateSimulation = useCallback(
    (next: Partial<SimulationConfig>) => {
      const updated = bundle.simulation.setConfig(next);
      setSimulationConfig(updated);
      setDataVersion((v) => v + 1);
    },
    [bundle],
  );

  const resetAllData = useCallback(async () => {
    await bundle.resetAllData();
    setSimulationConfig(bundle.simulation.getConfig());
    setDataVersion((v) => v + 1);
  }, [bundle]);

  const value = useMemo<ServicesContextValue>(
    () => ({
      services: bundle.services,
      simulationConfig,
      updateSimulation,
      resetAllData,
      dataVersion,
    }),
    [bundle.services, simulationConfig, updateSimulation, resetAllData, dataVersion],
  );

  return (
    <ServicesContext.Provider value={value}>
      {children}
    </ServicesContext.Provider>
  );
}

export function useServices(): ServicesContextValue {
  const ctx = useContext(ServicesContext);
  if (!ctx) {
    throw new Error('useServices must be used inside ServicesProvider');
  }
  return ctx;
}
