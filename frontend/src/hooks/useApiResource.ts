import { useCallback, useEffect, useEffectEvent, useState } from "react";

interface ResourceState<T> {
  requestKey?: string;
  dataKey?: string;
  data?: T;
  error?: string;
}

export interface ApiResource<T> {
  /** Data for the current key, if loaded. */
  data?: T;
  /** Most recent successful data for any key (for explicit stale display). */
  lastData?: T;
  loading: boolean;
  error?: string;
  retry: () => void;
}

/**
 * Loads `load()` whenever `key` changes; a null key disables loading.
 * Failures are surfaced as errors and are never replaced with other data.
 */
export function useApiResource<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): ApiResource<T> {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ResourceState<T>>({});
  const requestKey = key === null ? null : `${key}#${attempt}`;
  const run = useEffectEvent((signal: AbortSignal) => load(signal));

  useEffect(() => {
    if (requestKey === null || key === null) return;
    const controller = new AbortController();
    run(controller.signal).then(
      (data) => setState({ requestKey, dataKey: key, data }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "The request failed.";
        setState((current) => ({ ...current, requestKey, error: message }));
      },
    );
    return () => controller.abort();
  }, [requestKey, key]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const settled = requestKey !== null && state.requestKey === requestKey;
  return {
    data: key !== null && state.dataKey === key ? state.data : undefined,
    lastData: state.data,
    loading: requestKey !== null && !settled,
    error: settled ? state.error : undefined,
    retry,
  };
}
