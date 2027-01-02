/** Requests to the organiser area. It answers 404 to anyone who is no longer an organiser, also when a session ended. */
import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, api, errorText } from '../../lib/api.js';
import { useApp } from '../../lib/app-state.js';

/**
 * Sends one request. On a 404 it asks who is signed in now: an ended session may be renewed with the
 * key remembered on this device, and then the request is sent once more (a 404 changed nothing).
 * Otherwise the app shows the sign-in prompt or "Square not found" in place of the area.
 */
export function useOrganiserApi(): <T>(method: 'GET' | 'POST', path: string, body?: unknown) => Promise<T> {
  const { recheck } = useApp();
  return useCallback(
    async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
      try {
        return await api<T>(method, `/organiser${path}`, body);
      } catch (e) {
        if (!(e instanceof ApiClientError) || e.status !== 404) throw e;
        const me = await recheck();
        if (!me?.organiser) throw e;
        return api<T>(method, `/organiser${path}`, body);
      }
    },
    [recheck],
  );
}

/** Loads `path`, again whenever it changes or `reload` is called. Keeps the last answer while loading. */
export function useOrganiserData<T>(path: string): { data: T | null; error: string | null; setData: (d: T) => void; reload: () => void } {
  const send = useOrganiserApi();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let current = true;
    send<T>('GET', path).then(
      (d) => {
        if (!current) return;
        setData(d);
        setError(null);
      },
      (e: unknown) => current && setError(errorText(e)),
    );
    return () => {
      current = false;
    };
  }, [send, path, turn]);
  return { data, error, setData, reload: useCallback(() => setTurn((t) => t + 1), []) };
}
