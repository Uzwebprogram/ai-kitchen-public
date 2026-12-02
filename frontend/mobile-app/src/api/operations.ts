import { api } from './http';

// Shapes from contracts/openapi/operations.json; content texts arrive in the Accept-Language language.
export type AppConfig = {
  flags: Record<string, boolean>;
  maintenance: { active: boolean; message: string };
  min_version: { ios: string; android: string };
};
export type HomeContent = {
  greeting: string;
  banners: {
    id: string;
    action: 'premium' | 'device' | (string & {});
    image: string;
    title: string;
    subtitle: string;
  }[];
  sections: string[];
};
export type DeviceCard = {
  badge: string;
  title: string;
  subtitle: string;
  features: { icon: string; title: string; subtitle: string }[];
  faq: { q: string; a: string }[];
  consent: { text_version: string; device_launch: string; marketing: string };
  cities: string[];
};
type Doc<T> = {
  key: string;
  version: number;
  published_at: string;
  content: T;
};

export type Channel = 'push' | 'sms' | 'telegram';
export type Waitlist = {
  joined: boolean;
  entry: null | {
    name: string;
    phone: string;
    city: string;
    channels: Channel[];
    status: string;
    updated_at: string;
  };
  consents: {
    purpose: string;
    channel: string;
    text_version: string;
    granted_at: string;
  }[];
};
export type WaitlistForm = {
  name: string;
  phone: string;
  city: string;
  channels: Channel[];
  device_launch_consent: true;
  marketing_consent: boolean;
  text_version: string;
};

export type TicketType = 'recipe' | 'payment' | 'app' | 'account' | 'device' | 'other';
export type TicketStatus = 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
export type Ticket = {
  id: string;
  number: number;
  type: TicketType;
  subject: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
};
export type TicketDetail = Ticket & {
  messages: {
    id: string;
    author_type: 'customer' | 'staff' | (string & {});
    body: string;
    created_at: string;
  }[];
};

export type InboxItem = {
  id: string;
  kind: string;
  personal: boolean;
  title: string;
  body: string;
  created_at: string;
  read: boolean;
  read_at: string | null;
};
export type Inbox = {
  items: InboxItem[];
  unread_count: number;
  next_cursor: string | null;
};

export const operations = {
  appConfig: () => api<Doc<AppConfig>>('/v1/content/app_config'),
  home: () => api<Doc<HomeContent>>('/v1/content/home'),
  deviceCard: () => api<Doc<DeviceCard>>('/v1/content/device_card'),
  waitlist: () => api<Waitlist>('/v1/me/waitlist', { auth: 'required' }),
  joinWaitlist: (f: WaitlistForm) =>
    api<Waitlist>('/v1/me/waitlist', {
      method: 'PUT',
      body: f,
      auth: 'required',
    }),
  leaveWaitlist: () => api<void>('/v1/me/waitlist', { method: 'DELETE', auth: 'required' }),
  inbox: (cursor?: string) => api<Inbox>(`/v1/me/notifications?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { auth: 'required' }),
  markRead: (id: string) =>
    api<void>(`/v1/me/notifications/${id}/read`, {
      method: 'POST',
      auth: 'required',
    }),
  markAllRead: () =>
    api<{ marked: number }>('/v1/me/notifications/read-all', {
      method: 'POST',
      auth: 'required',
    }),
  tickets: () => api<{ items: Ticket[] }>('/v1/me/tickets', { auth: 'required' }),
  ticket: (id: string) => api<TicketDetail>(`/v1/me/tickets/${id}`, { auth: 'required' }),
  createTicket: (b: { type: TicketType; subject: string; message: string }) =>
    api<Ticket>('/v1/me/tickets', {
      method: 'POST',
      body: b,
      auth: 'required',
      idempotent: true,
    }),
  reply: (id: string, message: string) =>
    api<unknown>(`/v1/me/tickets/${id}/messages`, {
      method: 'POST',
      body: { message },
      auth: 'required',
      idempotent: true,
    }),
};

/** True when `v` is older than `min` (dotted numeric versions). */
export function olderThan(v: string, min: string): boolean {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}
