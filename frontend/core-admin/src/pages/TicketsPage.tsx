import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { dt, hasRole, useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';
import { useT } from '../i18n';
import { Kpi } from './RecipesPage';

type Status = 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
type Priority = 'low' | 'normal' | 'high' | 'urgent';
type Summary = {
  id: string;
  number: number;
  type: string;
  subject: string;
  status: Status;
  priority: Priority;
  assignee_id: string | null;
  version: number;
  account_id: string;
  updated_at: string;
};
type Detail = Summary & {
  messages: { id: string; author_type: 'customer' | 'staff'; author_id?: string; body: string; internal?: boolean; created_at: string }[];
  history: { actor_id: string; field: string; old_value: string | null; new_value: string | null; created_at: string }[];
};

const STATUSES: Status[] = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];
const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent'];
// Operations ROLES.tickets
const WRITE = ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'SUPPORT_MANAGER'];

/** Support queue and one ticket's conversation, status and internal notes (Operations admin API). */
export function TicketsPage({ staff, toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const { lang } = useT();
  const [status, setStatus] = useState<Status | ''>('');
  // ?account=<id> (from the Users page) shows one customer's tickets.
  const [params, setParams] = useSearchParams();
  const account = params.get('account') ?? '';
  const [openId, setOpenId] = useState<string | null>(null);
  const queue = useLoad(
    () => api<{ items: Summary[]; counts: Record<string, number> }>(`/v1/admin/tickets?limit=50${status ? `&status=${status}` : ''}${account ? `&account_id=${account}` : ''}`),
    [api, status, lang, account],
  );
  const detail = useLoad(() => (openId ? api<Detail>(`/v1/admin/tickets/${openId}`) : Promise.resolve(undefined)), [api, openId]);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const canWrite = hasRole(staff.roles, WRITE);

  const SL: Record<Status, string> = {
    open: L('Ochiq', 'Открыто', 'Open'),
    in_progress: L('Ishlanmoqda', 'В работе', 'In progress'),
    waiting_customer: L('Mijoz javobi kutilmoqda', 'Ждём клиента', 'Waiting for customer'),
    resolved: L('Hal qilindi', 'Решено', 'Resolved'),
    closed: L('Yopildi', 'Закрыто', 'Closed'),
  };
  const tone = (s: Status) => (s === 'open' ? 'info' : s === 'waiting_customer' ? 'warn' : s === 'resolved' || s === 'closed' ? 'ok' : 'line');
  const ptone = (p: Priority) => (p === 'urgent' ? 'err' : p === 'high' ? 'warn' : 'mute');

  const patch = async (change: Partial<Pick<Summary, 'status' | 'priority' | 'assignee_id'>>) => {
    const d = detail.data;
    if (!d) return;
    try {
      await api(`/v1/admin/tickets/${d.id}`, { method: 'PATCH', body: { ...change, version: d.version } });
      toast(L('Saqlandi', 'Сохранено', 'Saved'));
    } catch (e) {
      toast((e as Error).message);
    }
    detail.reload();
    queue.reload();
  };
  const send = async () => {
    const d = detail.data;
    if (!d) return;
    setBusy(true);
    try {
      await api(`/v1/admin/tickets/${d.id}/messages`, { method: 'POST', body: { message: reply.trim(), internal }, idempotent: true });
      setReply('');
      detail.reload();
      queue.reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const counts = queue.data?.counts ?? {};
  const d = detail.data;
  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('Murojaatlar', 'Обращения', 'Support tickets')}
            <span className="ref">Operations API</span>
          </h1>
          <p>
            {L(
              'Ichki eslatmalar mijozga koʻrinmaydi. Har bir oʻzgarish tarixga yoziladi.',
              'Внутренние заметки клиенту не видны. Каждое изменение пишется в историю.',
              'Internal notes are never shown to the customer. Every change is recorded.',
            )}
          </p>
        </div>
      </div>
      <div className="g4">
        <Kpi icon="life" label={SL.open} value={String(counts.open ?? 0)} />
        <Kpi icon="clock" label={SL.in_progress} value={String(counts.in_progress ?? 0)} />
        <Kpi icon="send" label={SL.waiting_customer} value={String(counts.waiting_customer ?? 0)} />
        <Kpi icon="check" label={SL.resolved} value={String((counts.resolved ?? 0) + (counts.closed ?? 0))} />
      </div>
      {account && (
        <div className="bar">
          <span className="pill info">account {account.slice(0, 8)}…</span>
          <button type="button" className="btn ghost sm" onClick={() => setParams({})}>
            {L('Filtrni olib tashlash', 'Сбросить фильтр', 'Clear filter')}
          </button>
        </div>
      )}
      <div className="tabs">
        {(['', ...STATUSES] as const).map((s) => (
          <span key={s || 'all'} className={`tab ${status === s ? 'on' : ''}`} role="button" tabIndex={0} onClick={() => setStatus(s)}>
            {s ? SL[s] : L('Barchasi', 'Все', 'All')}
          </span>
        ))}
      </div>
      <div className="g2" style={{ gridTemplateColumns: d ? '1fr 1fr' : '1fr', alignItems: 'start' }}>
        <div className="card p0">
          {queue.error ? (
            <div className="empty">{queue.error.message}</div>
          ) : !queue.data?.items.length ? (
            <div className="empty">{queue.loading ? L('Yuklanmoqda…', 'Загрузка…', 'Loading…') : L('Murojaatlar yoʻq', 'Обращений нет', 'No tickets')}</div>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{L('Mavzu', 'Тема', 'Subject')}</th>
                  <th>{L('Holat', 'Статус', 'Status')}</th>
                  <th>{L('Muhimlik', 'Приоритет', 'Priority')}</th>
                  <th>{L('Yangilangan', 'Обновлено', 'Updated')}</th>
                </tr>
              </thead>
              <tbody>
                {queue.data.items.map((x) => (
                  <tr key={x.id} onClick={() => setOpenId(x.id)} style={{ cursor: 'pointer', background: x.id === openId ? 'var(--lime-50, #EEF6E7)' : undefined }}>
                    <td className="mono">{x.number}</td>
                    <td>
                      <div className="nm">{x.subject}</div>
                      <div className="sub">{x.type}</div>
                    </td>
                    <td>
                      <span className={`pill ${tone(x.status)}`}>
                        <span className="d" />
                        {SL[x.status]}
                      </span>
                    </td>
                    <td>
                      <span className={`pill ${ptone(x.priority)}`}>{x.priority}</span>
                    </td>
                    <td>{dt(x.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {d && (
          <div className="card">
            <div className="card-h">
              <h3>
                #{d.number} · {d.subject}
              </h3>
              <button type="button" className="btn ghost sm" onClick={() => setOpenId(null)}>
                ✕
              </button>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <div className="fld">
                <label htmlFor="tk-status">{L('Holat', 'Статус', 'Status')}</label>
                <select id="tk-status" className="ctl" value={d.status} disabled={!canWrite} onChange={(e) => patch({ status: e.target.value as Status })}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {SL[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fld">
                <label htmlFor="tk-prio">{L('Muhimlik', 'Приоритет', 'Priority')}</label>
                <select id="tk-prio" className="ctl" value={d.priority} disabled={!canWrite} onChange={(e) => patch({ priority: e.target.value as Priority })}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fld" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn sec sm" disabled={!canWrite || d.assignee_id === staff.id} onClick={() => patch({ assignee_id: staff.id })}>
                  {d.assignee_id === staff.id ? L('Sizga biriktirilgan', 'Назначено вам', 'Assigned to you') : L('Oʻzimga olish', 'Взять себе', 'Assign to me')}
                </button>
              </div>
            </div>
            <a className="sub mono" href={`/account?id=${d.account_id}`}>
              account {d.account_id}
            </a>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '14px 0' }}>
              {d.messages.map((m) => (
                <div
                  key={m.id}
                  style={{
                    alignSelf: m.author_type === 'staff' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    padding: '9px 12px',
                    borderRadius: 12,
                    background: m.internal ? '#FFF5DE' : m.author_type === 'staff' ? '#E7F2DE' : '#F2F4F1',
                    border: m.internal ? '1px dashed #D9A43B' : undefined,
                  }}
                >
                  {m.internal && <div className="sub">{L('Ichki eslatma', 'Внутренняя заметка', 'Internal note')}</div>}
                  <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
                  <div className="sub">{dt(m.created_at)}</div>
                </div>
              ))}
            </div>
            {canWrite && (
              <div className="fld">
                <textarea
                  className="ctl ta"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={internal ? L('Ichki eslatma…', 'Внутренняя заметка…', 'Internal note…') : L('Mijozga javob…', 'Ответ клиенту…', 'Reply to the customer…')}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 500 }}>
                    <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                    {L('Ichki eslatma (mijozga koʻrinmaydi)', 'Внутренняя заметка (клиент не видит)', 'Internal note (hidden from the customer)')}
                  </label>
                  <button type="button" className="btn pri sm" disabled={busy || !reply.trim()} onClick={send}>
                    {L('Yuborish', 'Отправить', 'Send')}
                  </button>
                </div>
              </div>
            )}
            {d.history.length > 0 && (
              <details style={{ marginTop: 12 }}>
                <summary className="sub">{L('Oʻzgarishlar tarixi', 'История изменений', 'Change history')}</summary>
                {d.history.map((h, i) => (
                  <div key={i} className="sub">
                    {dt(h.created_at)} · {h.field}: {h.old_value ?? '—'} → {h.new_value ?? '—'}
                  </div>
                ))}
              </details>
            )}
          </div>
        )}
      </div>
    </>
  );
}
