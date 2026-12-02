import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { liveTicket, type ClientMessage, type ServerMessage, type Suggestion } from '../api/live';
import { useT } from '../i18n';
import { useCook } from './cook';

/**
 * Live assistant connection for the current cooking session. Ticket → WebSocket; every reconnect
 * takes a fresh ticket and starts from the snapshot. Pushed sessions go straight into the cook state.
 */
export type LiveStatus = 'idle' | 'connecting' | 'open' | 'closed';
export type LiveEntry = {
  id: string;
  who: 'me' | 'ai' | 'system';
  text: string;
  tone?: 'warn' | 'clarify';
  /** Answered by the backup model (primary AI unavailable): shown with a "zaxira" badge. */
  fallback?: boolean;
  at: number;
};
type Ctx = {
  status: LiveStatus;
  log: LiveEntry[];
  /** Latest assistant suggestion that asks the cook to confirm the step (camera saw it done). */
  confirm?: Suggestion;
  thinking: boolean;
  say: (text: string) => void;
  sendFrame: (base64: string) => void;
  interrupt: () => void;
  clearConfirm: () => void;
};
const LiveCtx = createContext<Ctx | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const { session, adopt } = useCook();
  const { lang, t } = useT();
  const [status, setStatus] = useState<LiveStatus>('idle');
  const [log, setLog] = useState<LiveEntry[]>([]);
  const [confirm, setConfirm] = useState<Suggestion>();
  const [thinking, setThinking] = useState(false);
  const ws = useRef<WebSocket | null>(null);
  // The cook context changes on every update; keep the socket effect independent of it.
  const adoptRef = useRef(adopt);
  adoptRef.current = adopt;
  const retry = useRef(0);
  const sessionId = session && (session.status === 'active' || session.status === 'paused') ? session.id : undefined;
  const push = useCallback((e: Omit<LiveEntry, 'id' | 'at'>) => setLog((l) => [...l.slice(-49), { ...e, id: randomUUID(), at: Date.now() }]), []);

  useEffect(() => {
    if (!sessionId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const connect = async () => {
      setStatus('connecting');
      try {
        const tk = await liveTicket(sessionId);
        if (stopped) return;
        const sock = new WebSocket(`${tk.ws_url}?ticket=${encodeURIComponent(tk.ticket)}&lang=${lang}`);
        ws.current = sock;
        sock.onopen = () => {
          retry.current = 0;
          setStatus('open');
        };
        sock.onmessage = (ev) => {
          let m: ServerMessage;
          try {
            m = JSON.parse(String(ev.data)) as ServerMessage;
          } catch {
            return;
          }
          switch (m.type) {
            case 'snapshot':
            case 'action_result':
            case 'conflict':
              adoptRef.current(m.session);
              break;
            case 'suggestion':
              setThinking(false);
              if (m.session) adoptRef.current(m.session);
              push({
                who: 'ai',
                text: m.suggestion.text,
                tone: m.status === 'clarify' ? 'clarify' : undefined,
                fallback: !!m.source?.fallback_used,
              });
              if (m.requires_confirmation) setConfirm(m);
              break;
            case 'degraded':
              setThinking(false);
              push({ who: 'system', text: m.message, tone: 'warn' });
              break;
            case 'cancelled':
              setThinking(false);
              break;
            case 'error':
              setThinking(false);
              push({ who: 'system', text: m.message, tone: 'warn' });
              break;
            default:
              break;
          }
        };
        sock.onclose = (ev) => {
          ws.current = null;
          setThinking(false);
          setStatus('closed');
          // 4404: the session is gone; otherwise reconnect with a new ticket (backoff up to 30 s).
          if (!stopped && ev.code !== 4404) timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry.current++));
        };
      } catch {
        setStatus('closed');
        if (!stopped) timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry.current++));
      }
    };
    void connect();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'resync' }));
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      sub.remove();
      ws.current?.close();
      ws.current = null;
      setStatus('idle');
    };
  }, [sessionId, lang, push]);

  const send = useCallback((m: ClientMessage) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return false;
    ws.current.send(JSON.stringify(m));
    return true;
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      status,
      log,
      confirm,
      thinking,
      say: (text) => {
        // A new utterance interrupts the previous answer on the server.
        if (send({ type: 'utterance', request_id: randomUUID(), text })) {
          push({ who: 'me', text });
          setThinking(true);
        } else push({ who: 'system', text: t('err.network'), tone: 'warn' });
      },
      sendFrame: (image_base64) => {
        if (send({ type: 'frame', request_id: randomUUID(), image_base64 })) setThinking(true);
      },
      interrupt: () => {
        send({ type: 'interrupt' });
        setThinking(false);
      },
      clearConfirm: () => setConfirm(undefined),
    }),
    [status, log, confirm, thinking, send, push, t],
  );
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>;
}

export function useLive(): Ctx {
  const v = useContext(LiveCtx);
  if (!v) throw new Error('useLive outside LiveProvider');
  return v;
}
