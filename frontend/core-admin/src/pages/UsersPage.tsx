import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { dt, fmt, hasRole, useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';
import { Icon } from '../shell/Icon';

type UserRow = {
  account_id: string;
  phone: string;
  name: string | null;
  status: 'active' | 'blocked';
  status_reason: string | null;
  status_changed_at: string | null;
  created_at: string;
  last_login_at: string | null;
};
type UserDetail = UserRow & {
  profile?: { experience?: string; goals?: string[]; diet?: string[]; allergies?: string[]; version?: number; updated_at?: string };
  history?: { action: string; actor_id?: string; reason?: string | null; created_at: string }[];
};

// Accounts roles (docs/handoff/profile-inbox.md)
const BLOCK = ['SUPER_ADMIN', 'ADMIN'];

/** Customers from Accounts: search, profile and preferences, block/unblock (audited). */
export function UsersPage({ staff, toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'' | 'active' | 'blocked'>('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [extra, setExtra] = useState<{ items: UserRow[]; cursor: string | null } | null>(null);
  const list = useLoad(async () => {
    setExtra(null);
    return api<{ items: UserRow[]; next_cursor: string | null; total?: number }>(
      `/v1/admin/users?limit=30${query ? `&q=${encodeURIComponent(query)}` : ''}${status ? `&status=${status}` : ''}`,
    );
  }, [api, query, status]);
  const detail = useLoad(() => (openId ? api<UserDetail>(`/v1/admin/users/${openId}`) : Promise.resolve(undefined)), [api, openId]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const canBlock = hasRole(staff.roles, BLOCK);
  const rows = [...(list.data?.items ?? []), ...(extra?.items ?? [])];
  const cursor = extra ? extra.cursor : (list.data?.next_cursor ?? null);

  const more = async () => {
    if (!cursor) return;
    const p = await api<{ items: UserRow[]; next_cursor: string | null }>(
      `/v1/admin/users?limit=30&cursor=${encodeURIComponent(cursor)}${query ? `&q=${encodeURIComponent(query)}` : ''}${status ? `&status=${status}` : ''}`,
    );
    setExtra((e) => ({ items: [...(e?.items ?? []), ...p.items], cursor: p.next_cursor }));
  };
  const toggleBlock = async (u: UserDetail) => {
    setBusy(true);
    try {
      await api(`/v1/admin/users/${u.account_id}/${u.status === 'blocked' ? 'unblock' : 'block'}`, { method: 'POST', body: { reason: reason.trim() } });
      toast(u.status === 'blocked' ? L('Blokdan chiqarildi', 'Разблокирован', 'Unblocked') : L('Bloklandi', 'Заблокирован', 'Blocked'));
      setReason('');
      detail.reload();
      list.reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const d = detail.data;

  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('Foydalanuvchilar', 'Пользователи', 'Users')}
            <span className="ref">Accounts API</span>
          </h1>
          <p>
            {list.data?.total !== undefined ? `${fmt(list.data.total)} ${L('ta akkaunt', 'аккаунтов', 'accounts')} · ` : ''}
            {L(
              'Telefonlar faqat SUPER_ADMIN va ADMIN uchun toʻliq koʻrinadi. Bloklash auditga yoziladi.',
              'Полные телефоны видят только SUPER_ADMIN и ADMIN. Блокировка пишется в аудит.',
              'Full phone numbers are visible to SUPER_ADMIN and ADMIN only. Blocking is audited.',
            )}
          </p>
        </div>
      </div>
      <form
        className="bar"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <span className="inp w">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Ism yoki telefon raqami', 'Имя или номер телефона', 'Name or phone number')} />
        </span>
        <select className="inp" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label={L('Holat', 'Статус', 'Status')}>
          <option value="">{L('Barchasi', 'Все', 'All')}</option>
          <option value="active">{L('Faol', 'Активные', 'Active')}</option>
          <option value="blocked">{L('Bloklangan', 'Заблокированные', 'Blocked')}</option>
        </select>
        <button type="submit" className="btn sec sm">
          {L('Qidirish', 'Найти', 'Search')}
        </button>
      </form>
      <div className="g2" style={{ gridTemplateColumns: d ? '3fr 2fr' : '1fr', alignItems: 'start' }}>
        <div className="card p0">
          {list.error ? (
            <div className="empty">{list.error.message}</div>
          ) : !rows.length ? (
            <div className="empty">{list.loading ? L('Yuklanmoqda…', 'Загрузка…', 'Loading…') : L('Topilmadi', 'Не найдено', 'Nothing found')}</div>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>{L('Foydalanuvchi', 'Пользователь', 'User')}</th>
                  <th>{L('Holat', 'Статус', 'Status')}</th>
                  <th>{L('Roʻyxatdan oʻtgan', 'Регистрация', 'Signed up')}</th>
                  <th>{L('Oxirgi kirish', 'Последний вход', 'Last sign-in')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.account_id} onClick={() => setOpenId(u.account_id)} style={{ cursor: 'pointer', background: u.account_id === openId ? '#EEF6E7' : undefined }}>
                    <td>
                      <div className="nm">{u.name ?? <span className="muted">{L('Ismsiz', 'Без имени', 'No name')}</span>}</div>
                      <div className="sub mono">{u.phone}</div>
                    </td>
                    <td>
                      <span className={`pill ${u.status === 'active' ? 'ok' : 'err'}`}>
                        <span className="d" />
                        {u.status === 'active' ? L('Faol', 'Активен', 'Active') : L('Bloklangan', 'Заблокирован', 'Blocked')}
                      </span>
                    </td>
                    <td>{dt(u.created_at)}</td>
                    <td>{u.last_login_at ? dt(u.last_login_at) : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {cursor && (
            <div style={{ padding: 12, textAlign: 'center' }}>
              <button type="button" className="btn ghost sm" onClick={more}>
                {L('Yana yuklash', 'Загрузить ещё', 'Load more')}
              </button>
            </div>
          )}
        </div>
        {d && (
          <div className="card">
            <div className="card-h">
              <h3>{d.name ?? L('Ismsiz', 'Без имени', 'No name')}</h3>
              <button type="button" className="btn ghost sm" onClick={() => setOpenId(null)}>
                ✕
              </button>
            </div>
            <dl className="kv">
              <dt>{L('Telefon', 'Телефон', 'Phone')}</dt>
              <dd className="mono">{d.phone}</dd>
              <dt>Account ID</dt>
              <dd className="mono">{d.account_id}</dd>
              <dt>{L('Tajriba', 'Опыт', 'Experience')}</dt>
              <dd>{d.profile?.experience ?? '—'}</dd>
              <dt>{L('Maqsadlar', 'Цели', 'Goals')}</dt>
              <dd>{d.profile?.goals?.join(', ') || '—'}</dd>
              <dt>{L('Parhez', 'Диета', 'Diet')}</dt>
              <dd>{d.profile?.diet?.join(', ') || '—'}</dd>
              <dt>{L('Allergiyalar', 'Аллергии', 'Allergies')}</dt>
              <dd>
                {d.profile?.allergies?.length
                  ? d.profile.allergies.map((a) => (
                      <span key={a} className="pill warn" style={{ marginRight: 4 }}>
                        {a}
                      </span>
                    ))
                  : '—'}
              </dd>
            </dl>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '12px 0' }}>
              <button type="button" className="btn sec sm" onClick={() => navigate(`/account?id=${d.account_id}`)}>
                {L('Obuna va bonus', 'Подписка и бонусы', 'Subscription and rewards')}
              </button>
              <button type="button" className="btn sec sm" onClick={() => navigate(`/tickets?account=${d.account_id}`)}>
                {L('Murojaatlari', 'Обращения', 'Tickets')}
              </button>
              <button type="button" className="btn sec sm" onClick={() => navigate(`/notif?account=${d.account_id}`)}>
                {L('Xabar yuborish', 'Написать', 'Send a message')}
              </button>
            </div>
            {d.status === 'blocked' && d.status_reason && (
              <div className="sub" style={{ marginBottom: 8 }}>
                {L('Bloklash sababi', 'Причина блокировки', 'Block reason')}: {d.status_reason}
              </div>
            )}
            <div className="fld">
              <label htmlFor="u-reason">{L('Sabab (auditga yoziladi)', 'Причина (в аудит)', 'Reason (audited)')}</label>
              <input id="u-reason" className="ctl" value={reason} onChange={(e) => setReason(e.target.value)} disabled={!canBlock} />
            </div>
            <button
              type="button"
              className={`btn ${d.status === 'blocked' ? 'pri' : 'dng'}`}
              style={{ marginTop: 8 }}
              disabled={!canBlock || busy || reason.trim().length < 3}
              onClick={() => toggleBlock(d)}
              title={canBlock ? undefined : L('Ruxsat yoʻq: SUPER_ADMIN yoki ADMIN', 'Нет доступа: SUPER_ADMIN или ADMIN', 'Not allowed: SUPER_ADMIN or ADMIN')}
            >
              {!canBlock && <Icon name="lock" size={14} />}
              {d.status === 'blocked' ? L('Blokdan chiqarish', 'Разблокировать', 'Unblock') : L('Bloklash', 'Заблокировать', 'Block')}
            </button>
            {d.history && d.history.length > 0 && (
              <details style={{ marginTop: 12 }}>
                <summary className="sub">{L('Xodimlar amallari', 'Действия сотрудников', 'Staff actions')}</summary>
                {d.history.map((h, i) => (
                  <div key={i} className="sub">
                    {dt(h.created_at)} · {h.action} {h.reason ? `· ${h.reason}` : ''}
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
