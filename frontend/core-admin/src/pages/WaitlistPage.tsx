import { useState, type FormEvent } from 'react';
import { dt, fmt, hasRole, useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';
import { Kpi } from './RecipesPage';

type Row = { account_id: string; name: string; phone: string; city: string; channels: string[]; lang: string; submissions: number; marketing: boolean; updated_at: string };
type Stats = {
  active: number;
  withdrawn: number;
  repeat_submissions: number;
  by_city: { city: string; n: number }[];
  by_channel: { channel: string; n: number }[];
  joined_per_day: { day: string; n: number }[];
};
type Export = { id: string; count: number; items: { account_id: string; name: string; phone: string; city: string; channels: string[]; lang: string }[] };

// Operations ROLES.waitlistExport
const EXPORT_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MARKETING_MANAGER'];

/** Air fryer waitlist: stats, masked list and an audited export with full numbers. */
export function WaitlistPage({ staff, toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const [city, setCity] = useState('');
  const [channel, setChannel] = useState('');
  const stats = useLoad(() => api<Stats>('/v1/admin/waitlist/stats'), [api]);
  const list = useLoad(
    () => api<{ items: Row[] }>(`/v1/admin/waitlist?limit=50${city ? `&city=${encodeURIComponent(city)}` : ''}${channel ? `&channel=${channel}` : ''}`),
    [api, city, channel],
  );
  const [purpose, setPurpose] = useState<'device_launch' | 'marketing'>('device_launch');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const canExport = hasRole(staff.roles, EXPORT_ROLES);
  const s = stats.data;
  const maxCity = Math.max(1, ...(s?.by_city.map((c) => c.n) ?? []));

  const doExport = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<Export>('/v1/admin/waitlist/exports', {
        method: 'POST',
        idempotent: true,
        body: { purpose, reason: reason.trim(), ...(city ? { city } : {}), ...(channel ? { channel } : {}) },
      });
      // CSV built in the browser: the export itself is already audited server-side.
      const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
      const csv = [
        'account_id,name,phone,city,channels,lang',
        ...r.items.map((x) => [x.account_id, x.name, x.phone, x.city, x.channels.join(' '), x.lang].map(esc).join(',')),
      ].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
      a.download = `waitlist-${purpose}-${r.id.slice(0, 8)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast(L(`${r.count} ta yozuv eksport qilindi`, `Выгружено записей: ${r.count}`, `${r.count} rows exported`));
      setReason('');
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('Kutish roʻyxati', 'Лист ожидания', 'Waitlist')}
            <span className="ref">Operations API</span>
          </h1>
          <p>
            {L(
              'Telefon raqamlar yashirilgan. Toʻliq raqamlar faqat sababi bilan eksportda chiqadi va auditga yoziladi.',
              'Номера скрыты. Полные номера — только в выгрузке с причиной, она пишется в аудит.',
              'Phone numbers are masked. Full numbers only appear in an export with a reason, which is audited.',
            )}
          </p>
        </div>
      </div>
      <div className="g4">
        <Kpi icon="list" label={L('Faol arizalar', 'Активные заявки', 'Active')} value={s ? fmt(s.active) : '—'} />
        <Kpi icon="close" label={L('Chiqqanlar', 'Отозвали', 'Withdrawn')} value={s ? fmt(s.withdrawn) : '—'} />
        <Kpi
          icon="refresh"
          label={L('Qayta yuborilgan', 'Повторные', 'Re-submitted')}
          value={s ? fmt(s.repeat_submissions) : '—'}
          sub={L('dublikatsiz', 'без дублей', 'no duplicates')}
        />
        <Kpi icon="send" label={L('Kanallar', 'Каналы', 'Channels')} value={s ? s.by_channel.map((c) => `${c.channel} ${c.n}`).join(' · ') || '—' : '—'} />
      </div>
      <div className="g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="card-h">
            <h3>{L('Shaharlar boʻyicha', 'По городам', 'By city')}</h3>
          </div>
          {(s?.by_city ?? []).map((c) => (
            <div key={c.city} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 40px', gap: 10, alignItems: 'center', margin: '6px 0' }}>
              <span>{c.city}</span>
              <div style={{ height: 8, borderRadius: 4, background: '#E8EEE6' }}>
                <div style={{ width: `${(c.n / maxCity) * 100}%`, height: '100%', borderRadius: 4, background: 'var(--brand, #1E4D3A)' }} />
              </div>
              <span className="mono" style={{ textAlign: 'right' }}>
                {c.n}
              </span>
            </div>
          ))}
          {s && !s.by_city.length && <div className="empty">{L('Hali ariza yoʻq', 'Заявок пока нет', 'No entries yet')}</div>}
        </div>
        <form className="card" onSubmit={doExport}>
          <div className="card-h">
            <h3>{L('Eksport (audit)', 'Выгрузка (аудит)', 'Export (audited)')}</h3>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="fld">
              <label htmlFor="wl-purpose">{L('Maqsad', 'Цель', 'Purpose')}</label>
              <select id="wl-purpose" className="ctl" value={purpose} onChange={(e) => setPurpose(e.target.value as typeof purpose)} disabled={!canExport}>
                <option value="device_launch">device_launch</option>
                <option value="marketing">marketing</option>
              </select>
            </div>
            <div className="fld" style={{ flex: 1, minWidth: 200 }}>
              <label htmlFor="wl-reason">{L('Sabab', 'Причина', 'Reason')}</label>
              <input id="wl-reason" className="ctl" value={reason} onChange={(e) => setReason(e.target.value)} disabled={!canExport} />
            </div>
            <button type="submit" className="btn pri" disabled={!canExport || busy || reason.trim().length < 3}>
              CSV
            </button>
          </div>
          <p className="sub" style={{ marginTop: 8 }}>
            {L(
              'Joriy shahar va kanal filtrlari eksportga ham qoʻllanadi. Faqat shu maqsadga rozilik berganlar chiqadi.',
              'Текущие фильтры города и канала применяются и к выгрузке. Попадут только давшие согласие на эту цель.',
              'The current city and channel filters apply. Only people who consented to this purpose are included.',
            )}
          </p>
        </form>
      </div>
      <div className="bar">
        <select className="inp" value={city} onChange={(e) => setCity(e.target.value)} aria-label={L('Shahar', 'Город', 'City')}>
          <option value="">{L('Barcha shaharlar', 'Все города', 'All cities')}</option>
          {(s?.by_city ?? []).map((c) => (
            <option key={c.city} value={c.city}>
              {c.city}
            </option>
          ))}
        </select>
        <select className="inp" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label={L('Kanal', 'Канал', 'Channel')}>
          <option value="">{L('Barcha kanallar', 'Все каналы', 'All channels')}</option>
          <option value="push">push</option>
          <option value="sms">sms</option>
          <option value="telegram">telegram</option>
        </select>
      </div>
      <div className="card p0">
        {list.error ? (
          <div className="empty">{list.error.message}</div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>{L('Ism', 'Имя', 'Name')}</th>
                <th>{L('Telefon', 'Телефон', 'Phone')}</th>
                <th>{L('Shahar', 'Город', 'City')}</th>
                <th>{L('Kanallar', 'Каналы', 'Channels')}</th>
                <th>{L('Til', 'Язык', 'Lang')}</th>
                <th className="r">{L('Yuborishlar', 'Отправок', 'Submissions')}</th>
                <th>{L('Yangilangan', 'Обновлено', 'Updated')}</th>
              </tr>
            </thead>
            <tbody>
              {(list.data?.items ?? []).map((r) => (
                <tr key={r.account_id}>
                  <td>{r.name}</td>
                  <td className="mono">{r.phone}</td>
                  <td>{r.city}</td>
                  <td>{r.channels.join(', ')}</td>
                  <td>{r.lang.toUpperCase()}</td>
                  <td className="r">{r.submissions}</td>
                  <td>{dt(r.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
