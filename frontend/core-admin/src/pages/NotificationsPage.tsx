import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { dt, useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';

type Tri = { uz: string; ru: string; en: string };
type Notification = {
  id: string;
  purpose: string;
  channel: string;
  audience?: 'waitlist' | 'all' | 'account';
  account_id?: string | null;
  read?: number;
  title: Tri;
  body: Tri;
  created_at: string;
  deliveries?: Record<string, number>;
};
const LANGS = ['uz', 'ru', 'en'] as const;

/** Consent-based notifications: compose in three languages, then the delivery report. */
export function NotificationsPage({ toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const list = useLoad(() => api<{ items: Notification[] }>('/v1/admin/notifications'), [api]);
  const [openId, setOpenId] = useState<string | null>(null);
  const report = useLoad(() => (openId ? api<Notification>(`/v1/admin/notifications/${openId}`) : Promise.resolve(undefined)), [api, openId]);
  // ?account=<id> (from the Users page) prefills a personal inbox message.
  const [params] = useSearchParams();
  const [audience, setAudience] = useState<'waitlist' | 'all' | 'account'>(params.get('account') ? 'account' : 'waitlist');
  const [accountId, setAccountId] = useState(params.get('account') ?? '');
  const [purpose, setPurpose] = useState(params.get('account') ? 'service' : 'device_launch');
  const [channel, setChannel] = useState(params.get('account') ? 'inbox' : 'push');
  const [title, setTitle] = useState<Tri>({ uz: '', ru: '', en: '' });
  const [body, setBody] = useState<Tri>({ uz: '', ru: '', en: '' });
  const [busy, setBusy] = useState(false);
  const complete = LANGS.every((l) => title[l].trim() && body[l].trim()) && (audience !== 'account' || /^[0-9a-f-]{36}$/i.test(accountId.trim()));

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !window.confirm(
        L(
          'Xabarni navbatga qoʻyamizmi? Faqat rozilik bergan foydalanuvchilarga yuboriladi.',
          'Поставить в очередь? Получат только давшие согласие.',
          'Queue this message? Only people who consented will receive it.',
        ),
      )
    )
      return;
    setBusy(true);
    try {
      const r = await api<{ id: string; queued: number }>('/v1/admin/notifications', {
        method: 'POST',
        idempotent: true,
        body: { purpose, channel, title, body, audience, ...(audience === 'account' ? { account_id: accountId.trim() } : {}) },
      });
      toast(L(`Navbatga qoʻyildi: ${r.queued}`, `В очереди: ${r.queued}`, `Queued: ${r.queued}`));
      setTitle({ uz: '', ru: '', en: '' });
      setBody({ uz: '', ru: '', en: '' });
      list.reload();
      setOpenId(r.id);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const d = report.data?.deliveries;
  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('Bildirishnomalar', 'Уведомления', 'Notifications')}
            <span className="ref">Operations API</span>
          </h1>
          <p>
            {L(
              'Xabar faqat tanlangan maqsad va kanalga rozilik berganlarga ketadi. Hozircha yuborish log adapterida (haqiqiy SMS/push yoʻq).',
              'Сообщение получат только давшие согласие на цель и канал. Пока отправка идёт в лог-адаптер (без реальных SMS/push).',
              'Only people who consented to the purpose and channel receive it. Delivery currently goes to a log adapter (no real SMS/push).',
            )}
          </p>
        </div>
      </div>
      <div className="g2" style={{ alignItems: 'start' }}>
        <form className="card" onSubmit={send}>
          <div className="card-h">
            <h3>{L('Yangi xabar', 'Новое сообщение', 'New message')}</h3>
          </div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <div className="fld">
              <label htmlFor="n-aud">{L('Kimga', 'Кому', 'To')}</label>
              <select
                id="n-aud"
                className="ctl"
                value={audience}
                onChange={(e) => {
                  const a = e.target.value as typeof audience;
                  setAudience(a);
                  // Inbox messages to customers are service messages; waitlist campaigns keep their purposes.
                  if (a !== 'waitlist') {
                    setPurpose('service');
                    setChannel('inbox');
                  } else {
                    setPurpose('device_launch');
                    setChannel('push');
                  }
                }}
              >
                <option value="waitlist">{L('Kutish roʻyxati', 'Лист ожидания', 'Waitlist')}</option>
                <option value="all">{L('Barcha mijozlar (inbox)', 'Все клиенты (inbox)', 'All customers (inbox)')}</option>
                <option value="account">{L('Bitta mijoz (inbox)', 'Один клиент (inbox)', 'One customer (inbox)')}</option>
              </select>
            </div>
            {audience === 'account' && (
              <div className="fld" style={{ minWidth: 300 }}>
                <label htmlFor="n-acc">Account ID</label>
                <input id="n-acc" className="ctl mono" value={accountId} onChange={(e) => setAccountId(e.target.value)} />
              </div>
            )}
            <div className="fld">
              <label htmlFor="n-purpose">{L('Maqsad', 'Цель', 'Purpose')}</label>
              <select id="n-purpose" className="ctl" value={purpose} disabled={audience !== 'waitlist'} onChange={(e) => setPurpose(e.target.value)}>
                <option value="device_launch">device_launch</option>
                <option value="marketing">marketing</option>
                <option value="service">service</option>
              </select>
            </div>
            <div className="fld">
              <label htmlFor="n-channel">{L('Kanal', 'Канал', 'Channel')}</label>
              <select id="n-channel" className="ctl" value={channel} disabled={audience !== 'waitlist'} onChange={(e) => setChannel(e.target.value)}>
                <option value="push">push</option>
                <option value="sms">sms</option>
                <option value="telegram">telegram</option>
                <option value="inbox">inbox</option>
              </select>
            </div>
          </div>
          {LANGS.map((l) => (
            <div key={l} style={{ display: 'grid', gridTemplateColumns: '36px 1fr', gap: 8, marginBottom: 8 }}>
              <span className="pill line" style={{ alignSelf: 'start', marginTop: 8 }}>
                {l.toUpperCase()}
              </span>
              <div className="fld">
                <input
                  className="ctl"
                  placeholder={L('Sarlavha', 'Заголовок', 'Title')}
                  value={title[l]}
                  onChange={(e) => setTitle({ ...title, [l]: e.target.value })}
                  aria-label={`title ${l}`}
                />
                <textarea
                  className="ctl ta"
                  placeholder={L('Matn', 'Текст', 'Body')}
                  value={body[l]}
                  onChange={(e) => setBody({ ...body, [l]: e.target.value })}
                  aria-label={`body ${l}`}
                />
              </div>
            </div>
          ))}
          <button type="submit" className="btn pri" disabled={!complete || busy}>
            {L('Navbatga qoʻyish', 'Поставить в очередь', 'Queue')}
          </button>
          {!complete && (
            <span className="sub" style={{ marginLeft: 10 }}>
              {L('Uchala til toʻldirilishi kerak', 'Нужны все три языка', 'All three languages are required')}
            </span>
          )}
        </form>
        <div className="card p0">
          <div className="card-h" style={{ padding: '16px 18px 0' }}>
            <h3>{L('Yuborilganlar', 'Отправленные', 'Sent')}</h3>
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>{L('Sana', 'Дата', 'Date')}</th>
                <th>{L('Sarlavha', 'Заголовок', 'Title')}</th>
                <th>{L('Maqsad / kanal', 'Цель / канал', 'Purpose / channel')}</th>
              </tr>
            </thead>
            <tbody>
              {(list.data?.items ?? []).map((n) => (
                <tr key={n.id} onClick={() => setOpenId(n.id)} style={{ cursor: 'pointer', background: n.id === openId ? '#EEF6E7' : undefined }}>
                  <td>{dt(n.created_at)}</td>
                  <td>{n.title.uz}</td>
                  <td>
                    {n.audience ?? 'waitlist'} · {n.purpose} · {n.channel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {d && (
            <div style={{ padding: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="pill info">queued {d.queued}</span>
              <span className="pill ok">sent {d.sent}</span>
              <span className="pill mute">skipped_no_consent {d.skipped_no_consent}</span>
              <span className="pill err">failed {d.failed}</span>
              {report.data?.read !== undefined && <span className="pill line">read {report.data.read}</span>}
              <button type="button" className="btn ghost sm" onClick={report.reload}>
                {L('Yangilash', 'Обновить', 'Refresh')}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
