import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fmt, useApi, useL } from '../api';
import type { Staff } from '../auth/AuthContext';
import { Icon } from '../shell/Icon';
import { Kpi } from './RecipesPage';

type Entry = {
  id: string;
  kind: string;
  amount: number;
  title: string;
  code: string;
  reverses_id: string | null;
  created_at: string;
  reason?: string | null;
  actor_id?: string | null;
};
type AdminAccount = {
  account_id: string;
  tier: 'free' | 'premium';
  subscription: null | { plan_name: string; status: string; will_renew: boolean; current_period_end: string; trial_end: string | null; provider: string };
  bonus: null | { balance: number; referral_code: string; referred_by: string | null; entries: Entry[] };
  purchases: { id: string; plan_code: string; provider: string; status: string; failure_code: string | null; created_at: string }[];
  provider_events: { provider: string; external_id: string; type: string; occurred_at: string; outcome: string }[];
};

// Commerce role rules (docs/handoff/commerce.md).
const ADJUST_ROLES = ['SUPER_ADMIN', 'FINANCE_MANAGER'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One customer's subscription, bonus ledger, purchases and store events, with manual bonus corrections. */
export function AccountCommercePage({ staff, toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  // Subscription and purchase states come as API codes; unknown ones are shown as is.
  const statusLabel = (code: string) =>
    (
      ({
        trialing: L('Sinov davri', 'Пробный период', 'Trial'),
        active: L('Faol', 'Активна', 'Active'),
        grace: L('Imtiyozli davr', 'Льготный период', 'Grace period'),
        past_due: L('Toʻlov kechikkan', 'Просрочена оплата', 'Past due'),
        canceled: L('Bekor qilingan', 'Отменена', 'Canceled'),
        expired: L('Muddati tugagan', 'Истекла', 'Expired'),
        pending: L('Kutilmoqda', 'В ожидании', 'Pending'),
        succeeded: L('Muvaffaqiyatli', 'Успешно', 'Succeeded'),
        failed: L('Xato', 'Ошибка', 'Failed'),
        refunded: L('Qaytarilgan', 'Возвращено', 'Refunded'),
      }) as Record<string, string>
    )[code] ?? code;
  const [params, setParams] = useSearchParams();
  const [id, setId] = useState(params.get('id') ?? '');
  const [acc, setAcc] = useState<AdminAccount>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const canAdjust = staff.roles.some((r) => ADJUST_ROLES.includes(r));
  // Fixed DD.MM.YYYY HH:mm: browsers render the uz-UZ locale inconsistently ("2026 M11 24").
  const dt = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  const load = async (accountId = id.trim()) => {
    if (!UUID.test(accountId)) return setError(L('Account ID UUID boʻlishi kerak', 'Account ID должен быть UUID', 'Account ID must be a UUID'));
    setLoading(true);
    setError(undefined);
    try {
      setAcc(await api<AdminAccount>(`/v1/admin/commerce/accounts/${accountId}`));
      setParams({ id: accountId }, { replace: true });
    } catch (e) {
      setAcc(undefined);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  // Open straight from a link with ?id=
  const [first, setFirst] = useState(true);
  if (first) {
    setFirst(false);
    if (UUID.test(id)) void load(id);
  }

  const adjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!acc) return;
    setBusy('adj');
    try {
      await api(`/v1/admin/commerce/accounts/${acc.account_id}/bonus-adjustments`, { method: 'POST', body: { amount: Number(amount), reason: reason.trim() }, idempotent: true });
      toast(L('Tuzatish yozildi', 'Корректировка записана', 'Adjustment recorded'));
      setAmount('');
      setReason('');
      await load(acc.account_id);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const reverse = async (entry: Entry) => {
    if (!acc) return;
    const why = window.prompt(L('Bekor qilish sababi', 'Причина отмены', 'Reason for the reversal'));
    if (!why?.trim()) return;
    setBusy(entry.id);
    try {
      await api(`/v1/admin/commerce/accounts/${acc.account_id}/bonus-entries/${entry.id}/reversal`, { method: 'POST', body: { reason: why.trim() }, idempotent: true });
      toast(L('Yozuv bekor qilindi', 'Запись отменена', 'Entry reversed'));
      await load(acc.account_id);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const reversed = new Set(acc?.bonus?.entries.map((x) => x.reverses_id).filter(Boolean));
  const sub = acc?.subscription;

  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('Obuna va bonus', 'Подписка и бонусы', 'Subscription and rewards')}
            <span className="ref">Commerce API</span>
          </h1>
          <p>
            {L(
              'Mijozning obunasi, bonus tarixi, xaridlari va doʻkon hodisalari. Tuzatishlar audit jurnaliga yoziladi.',
              'Подписка клиента, история бонусов, покупки и события магазина. Корректировки пишутся в аудит.',
              'A customer’s subscription, bonus history, purchases and store events. Corrections are audited.',
            )}
          </p>
        </div>
      </div>
      <form
        className="bar"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <span className="inp w" style={{ width: 420 }}>
          <Icon name="search" size={16} />
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="Account ID (UUID)" className="mono" />
        </span>
        <button type="submit" className="btn pri sm" disabled={loading}>
          {loading ? L('Yuklanmoqda…', 'Загрузка…', 'Loading…') : L('Ochish', 'Открыть', 'Open')}
        </button>
      </form>
      {error && <div className="card empty">{error}</div>}
      {acc && (
        <>
          <div className="g4">
            <Kpi icon="crown" label={L('Tarif', 'Тариф', 'Tier')} value={acc.tier === 'premium' ? 'Premium' : 'Free'} sub={sub ? sub.plan_name : undefined} />
            <Kpi
              icon="clock"
              label={L('Holat', 'Статус', 'Status')}
              value={sub ? statusLabel(sub.status) : '—'}
              sub={sub ? `${L('gacha', 'до', 'until')} ${dt(sub.trial_end ?? sub.current_period_end)}` : undefined}
            />
            <Kpi
              icon="gift"
              label={L('Bonus balans', 'Бонусный баланс', 'Bonus balance')}
              value={acc.bonus ? fmt(acc.bonus.balance) : '—'}
              sub={acc.bonus ? `${L('kod', 'код', 'code')} ${acc.bonus.referral_code}` : undefined}
            />
            <Kpi
              icon="card"
              label={L('Xaridlar', 'Покупки', 'Purchases')}
              value={String(acc.purchases.length)}
              sub={sub ? `${sub.provider} · ${sub.will_renew ? L('yangilanadi', 'продлевается', 'renews') : L('yangilanmaydi', 'не продлевается', 'no renewal')}` : undefined}
            />
          </div>

          <div className="card">
            <div className="card-h">
              <h3>{L('Bonusni qoʻlda tuzatish', 'Ручная корректировка бонусов', 'Manual bonus adjustment')}</h3>
            </div>
            <form onSubmit={adjust} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div className="fld" style={{ width: 140 }}>
                <label htmlFor="adj-amount">{L('Miqdor (±)', 'Сумма (±)', 'Amount (±)')}</label>
                <input id="adj-amount" className="ctl" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!canAdjust} />
              </div>
              <div className="fld" style={{ flex: 1, minWidth: 240 }}>
                <label htmlFor="adj-reason">{L('Sabab', 'Причина', 'Reason')}</label>
                <input id="adj-reason" className="ctl" value={reason} onChange={(e) => setReason(e.target.value)} disabled={!canAdjust} />
              </div>
              <button
                type="submit"
                className="btn pri"
                disabled={!canAdjust || !Number(amount) || !reason.trim() || busy === 'adj'}
                title={
                  canAdjust
                    ? undefined
                    : L('Ruxsat yoʻq: SUPER_ADMIN yoki FINANCE_MANAGER', 'Нет доступа: SUPER_ADMIN или FINANCE_MANAGER', 'Not allowed: SUPER_ADMIN or FINANCE_MANAGER')
                }
              >
                {!canAdjust && <Icon name="lock" size={15} />}
                {L('Yozish', 'Записать', 'Record')}
              </button>
            </form>
          </div>

          <div className="card p0">
            <div className="card-h" style={{ padding: '16px 18px 0' }}>
              <h3>{L('Bonus tarixi', 'История бонусов', 'Bonus history')}</h3>
            </div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{L('Sana', 'Дата', 'Date')}</th>
                  <th>{L('Yozuv', 'Запись', 'Entry')}</th>
                  <th>{L('Turi', 'Тип', 'Kind')}</th>
                  <th>{L('Sabab', 'Причина', 'Reason')}</th>
                  <th className="r">{L('Ball', 'Баллы', 'Points')}</th>
                  <th className="r" />
                </tr>
              </thead>
              <tbody>
                {(acc.bonus?.entries ?? []).map((x) => (
                  <tr key={x.id}>
                    <td>{dt(x.created_at)}</td>
                    <td>{x.title}</td>
                    <td>
                      <span className="pill line">{x.kind}</span>
                    </td>
                    <td>{x.reason ?? <span className="muted">—</span>}</td>
                    <td className="r" style={{ color: x.amount > 0 ? 'var(--lime-d, #43801B)' : undefined, fontWeight: 600 }}>
                      {x.amount > 0 ? '+' : '−'}
                      {fmt(Math.abs(x.amount))}
                    </td>
                    <td className="r">
                      {x.kind !== 'reversal' && !reversed.has(x.id) && (
                        <button type="button" className="btn sec sm" disabled={!canAdjust || busy === x.id} onClick={() => reverse(x)}>
                          {L('Bekor qilish', 'Отменить', 'Reverse')}
                        </button>
                      )}
                      {reversed.has(x.id) && <span className="pill mute">{L('bekor qilingan', 'отменено', 'reversed')}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="g2">
            <div className="card p0">
              <div className="card-h" style={{ padding: '16px 18px 0' }}>
                <h3>{L('Xaridlar', 'Покупки', 'Purchases')}</h3>
              </div>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{L('Sana', 'Дата', 'Date')}</th>
                    <th>{L('Tarif', 'Тариф', 'Plan')}</th>
                    <th>{L('Provayder', 'Провайдер', 'Provider')}</th>
                    <th>{L('Holat', 'Статус', 'Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {acc.purchases.map((p) => (
                    <tr key={p.id}>
                      <td>{dt(p.created_at)}</td>
                      <td className="mono">{p.plan_code}</td>
                      <td>{p.provider}</td>
                      <td>
                        <span className={`pill ${p.status === 'succeeded' ? 'ok' : p.status === 'failed' ? 'err' : 'warn'}`}>
                          <span className="d" />
                          {statusLabel(p.status)}
                          {p.failure_code ? ` · ${p.failure_code}` : ''}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card p0">
              <div className="card-h" style={{ padding: '16px 18px 0' }}>
                <h3>{L('Doʻkon hodisalari', 'События магазина', 'Store events')}</h3>
              </div>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{L('Vaqt', 'Время', 'Time')}</th>
                    <th>{L('Hodisa', 'Событие', 'Event')}</th>
                    <th>{L('Natija', 'Результат', 'Outcome')}</th>
                  </tr>
                </thead>
                <tbody>
                  {acc.provider_events.map((ev) => (
                    <tr key={ev.provider + ev.external_id}>
                      <td>{dt(ev.occurred_at)}</td>
                      <td>
                        {ev.type} <span className="sub">{ev.provider}</span>
                      </td>
                      <td>{ev.outcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}
