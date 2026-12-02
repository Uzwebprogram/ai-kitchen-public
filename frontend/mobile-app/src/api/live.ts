import { api } from './http';
import type { CookingSession } from './kitchen';

// contracts/openapi/live.json: ticket over the gateway, then a WebSocket to the Live Gateway.
export type Ticket = { ticket: string; expires_in: number; ws_url: string };
export const liveTicket = (session_id: string) =>
  api<Ticket>('/v1/live/tickets', {
    method: 'POST',
    body: { session_id },
    auth: 'required',
  });

export type Suggestion = {
  type: 'suggestion';
  request_id: string;
  status: 'ok' | 'clarify';
  observation?: string;
  suggestion: {
    action: 'stay' | 'advance' | 'answer';
    step_index: number;
    text: string;
  };
  reason?: string | null;
  applied?: boolean;
  requires_confirmation?: boolean;
  session?: CookingSession;
  source?: { provider: string; model: string; fallback_used: boolean };
};
export type ServerMessage =
  | { type: 'snapshot'; session: CookingSession }
  | Suggestion
  | { type: 'cancelled'; request_id: string }
  | { type: 'dropped'; request_id: string; reason: 'busy' | 'rate' }
  | {
      type: 'degraded';
      request_id: string;
      reason: 'quota_exceeded' | 'ai_unavailable' | 'ai_timeout';
      allowed_mode: 'manual';
      message: string;
    }
  | {
      type: 'action_result';
      action_id: string;
      applied: boolean;
      session: CookingSession;
    }
  | { type: 'conflict'; action_id: string; session: CookingSession }
  | {
      type: 'error';
      request_id?: string;
      action_id?: string;
      code: string;
      message: string;
      retryable?: boolean;
    }
  | { type: 'pong' };

export type ClientMessage =
  | { type: 'utterance'; request_id: string; text: string }
  | { type: 'frame'; request_id: string; image_base64: string }
  | { type: 'interrupt' }
  | { type: 'resync' }
  | { type: 'ping' };
