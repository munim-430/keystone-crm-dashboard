import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fetchSnapshot } from './supabase';
import { visibleSnapshot } from './scope';
import { useTenant } from './tenant';
import type { Snapshot } from './types';

interface DataState {
  snapshot: Snapshot | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const DataContext = createContext<DataState | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { config, loading: tenantLoading } = useTenant();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await fetchSnapshot());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load data from Supabase.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // The raw snapshot is tenant-wide. It is scoped to the caller's hub only
  // after the fresh tenant configuration has answered; until then no rows are
  // exposed, so a caller never sees the whole tenant during boot.
  const visible = useMemo(
    () => visibleSnapshot(snapshot, config, tenantLoading),
    [snapshot, tenantLoading, config],
  );

  const value = useMemo(
    () => ({ snapshot: visible, loading: loading || tenantLoading, error, refresh }),
    [visible, loading, tenantLoading, error, refresh],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataState {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData must be used inside DataProvider');
  return value;
}
