import { DependencyList, useCallback, useEffect, useRef, useState } from "react";
import { parseError, Page } from "../services/api";

/** Loads data from the backend with loading / error state and manual reload. */
export function useFetch<T = any>(loader: () => Promise<Page<T>>, deps: DependencyList = []) {
  const [data, setData] = useState<T | null>(null);
  const [meta, setMeta] = useState<Page<T>["meta"]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const run = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loader();
      if (id !== seq.current) return;
      setData(res.data);
      setMeta(res.meta);
    } catch (e) {
      if (id !== seq.current) return;
      setError(parseError(e).message);
    } finally {
      if (id === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  return { data, meta, loading, error, reload: run, setData };
}

export function useDebounced<T>(value: T, delay = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}
