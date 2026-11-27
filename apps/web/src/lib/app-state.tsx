/** Global app state: public config, current principal and session-lost handling. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { GameDetail, MeResponse, Principal, PublicConfig } from '@war-machines/shared';
import { errorText, get, onSessionLost } from './api.js';

interface AppState {
  config: PublicConfig | null;
  currentGame: GameDetail | null;
  principal: Principal | null;
  loading: boolean;
  error: string | null;
  sessionLost: boolean;
  setPrincipal: (p: Principal | null) => void;
  refresh: () => Promise<void>;
  dismissSessionLost: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [currentGame, setCurrentGame] = useState<GameDetail | null>(null);
  const [principal, setPrincipal] = useState<Principal | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionLost, setSessionLost] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [cfg, me, game] = await Promise.all([get<PublicConfig>('/config'), get<MeResponse>('/auth/me'), get<GameDetail>('/games/current')]);
      setConfig(cfg);
      setPrincipal(me.principal);
      setCurrentGame(game);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return onSessionLost(() => {
      setPrincipal(null);
      setSessionLost(true);
    });
  }, [refresh]);

  useEffect(() => {
    if (config) document.title = `War Machines · ${config.clubName}`;
  }, [config]);

  return (
    <Ctx.Provider
      value={{ config, currentGame, principal, loading, error, sessionLost, setPrincipal, refresh, dismissSessionLost: () => setSessionLost(false) }}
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
