/** Global app state: public config, current principal and session-lost handling. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GameDetail, MeResponse, Principal, PublicConfig, VersionResponse } from '@war-machines/shared';
import { ApiClientError, errorText, get, onSessionLost, post } from './api.js';
import { forgetKey, loadRememberedKey } from './remembered-key.js';

/** The signed-in player as `/auth/me` describes them, or `fallback` when that can't be read. */
async function fullPrincipal(fallback: Principal | null): Promise<Principal | null> {
  try {
    return (await get<MeResponse>('/auth/me')).principal ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Signs in with the key remembered on this device (spec 004 FR-412a). Returns the principal, or null.
 * A key the server rejects (401) is forgotten so it is never retried; other errors leave it in place.
 */
async function signInWithRememberedKey(): Promise<Principal | null> {
  const k = loadRememberedKey();
  if (!k) return null;
  try {
    const me = await post<MeResponse>('/auth/login', { callsign: k.callsign, accessKey: k.accessKey });
    return await fullPrincipal(me.principal);
  } catch (e) {
    if (e instanceof ApiClientError && e.status === 401) forgetKey();
    return null;
  }
}

interface AppState {
  config: PublicConfig | null;
  currentGame: GameDetail | null;
  /** Deployed version and build time, for the footer (null until loaded or if unavailable). */
  version: VersionResponse | null;
  principal: Principal | null;
  loading: boolean;
  error: string | null;
  sessionLost: boolean;
  setPrincipal: (p: Principal | null) => void;
  /**
   * After signing in, joining or recovering: uses the principal in that answer at once, then re-reads
   * it, because only `/auth/me` carries the fog handicap and the organiser role (spec 020, R10).
   */
  signedIn: (p: Principal | null) => Promise<void>;
  /** Asks the server who is signed in now, signing in again with a remembered key if need be. */
  recheck: () => Promise<Principal | null>;
  refresh: () => Promise<void>;
  dismissSessionLost: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [currentGame, setCurrentGame] = useState<GameDetail | null>(null);
  const [version, setVersion] = useState<VersionResponse | null>(null);
  const [principal, storePrincipal] = useState<Principal | null>(null);
  // Counts changes, so a slow re-read never overwrites a later one (signing out, for example).
  const change = useRef(0);
  const setPrincipal = useCallback((p: Principal | null) => {
    change.current++;
    storePrincipal(p);
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionLost, setSessionLost] = useState(false);

  const signedIn = useCallback(
    async (p: Principal | null) => {
      setPrincipal(p);
      const mine = change.current;
      const full = await fullPrincipal(p);
      if (change.current === mine) setPrincipal(full);
    },
    [setPrincipal],
  );

  const recheck = useCallback(async () => {
    const me = await get<MeResponse>('/auth/me');
    const p = me.principal ?? (await signInWithRememberedKey());
    setPrincipal(p);
    return p;
  }, [setPrincipal]);

  const refresh = useCallback(async () => {
    try {
      const [cfg, me, game] = await Promise.all([get<PublicConfig>('/config'), get<MeResponse>('/auth/me'), get<GameDetail>('/games/current')]);
      setConfig(cfg);
      setPrincipal(me.principal ?? (await signInWithRememberedKey()));
      setCurrentGame(game);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [setPrincipal]);

  useEffect(() => {
    get<VersionResponse>('/version')
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  useEffect(() => {
    void refresh();
    return onSessionLost(() => {
      setPrincipal(null);
      // A remembered key quietly starts a new session; otherwise tell the member to sign in again.
      void signInWithRememberedKey().then((p) => {
        if (p) setPrincipal(p);
        else setSessionLost(true);
      });
    });
  }, [refresh, setPrincipal]);

  useEffect(() => {
    if (config) document.title = `War Machines · ${config.clubName}`;
  }, [config]);

  return (
    <Ctx.Provider
      value={{
        config,
        currentGame,
        version,
        principal,
        loading,
        error,
        sessionLost,
        setPrincipal,
        signedIn,
        recheck,
        refresh,
        dismissSessionLost: () => setSessionLost(false),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}
