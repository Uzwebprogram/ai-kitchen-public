import { useState } from 'react';
import { fmt, useApi, useL, useLoad } from '../api';
import { Kpi } from './RecipesPage';

type Row = {
  key: string | null;
  calls: number;
  cost_usd_micros: number;
  fallback_calls: number;
  degraded_calls: number;
  clarify_calls: number;
  input_tokens: number;
  output_tokens: number;
  images: number;
  p95_latency_ms: number;
};
type Usage = { total_cost_usd_micros: number; total_calls: number; items: Row[] };
type Group = 'day' | 'month' | 'feature' | 'model' | 'account' | 'session' | 'config';

const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(micros < 10_000 ? 4 : 2)}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** AI calls and cost from AI Core usage records (USD micros, days in Asia/Tashkent). */
export function AiUsagePage() {
  const api = useApi();
  const L = useL();
  const [group, setGroup] = useState<Group>('day');
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86400_000)));
  const [to, setTo] = useState(iso(new Date()));
  const u = useLoad(() => api<Usage>(`/v1/admin/ai/usage?group_by=${group}&from=${from}&to=${to}`), [api, group, from, to]);
  const rows = u.data?.items ?? [];
  const sum = (k: keyof Row) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const maxCalls = Math.max(1, ...rows.map((r) => r.calls));
  const groups: [Group, string][] = [
    ['day', L('Kun', 'День', 'Day')],
    ['month', L('Oy', 'Месяц', 'Month')],
    ['feature', L('Funksiya', 'Функция', 'Feature')],
    ['model', L('Model', 'Модель', 'Model')],
    ['config', L('Versiya', 'Версия', 'Version')],
    ['account', L('Akkaunt', 'Аккаунт', 'Account')],
    ['session', L('Sessiya', 'Сессия', 'Session')],
  ];
  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('AI xarajatlari', 'Расходы на AI', 'AI cost')}
            <span className="ref">AI Core</span>
          </h1>
          <p>
            {L(
              'Har bir chaqiruv bir marta hisoblanadi: provayder, model, versiya, tokenlar va narx bilan. Kunlar Toshkent vaqti bilan.',
              'Каждый вызов учитывается один раз: провайдер, модель, версия, токены и цена. Дни — по ташкентскому времени.',
              'Each call is accounted once with provider, model, version, tokens and price. Days use Tashkent time.',
            )}
          </p>
        </div>
      </div>
      <div className="g4">
        <Kpi icon="sparkle" label={L('Chaqiruvlar', 'Вызовы', 'Calls')} value={u.data ? fmt(u.data.total_calls) : '—'} />
        <Kpi icon="card" label={L('Xarajat', 'Расход', 'Cost')} value={u.data ? usd(u.data.total_cost_usd_micros) : '—'} />
        <Kpi icon="refresh" label={L('Zaxira / ishlamadi', 'Резерв / отказ', 'Fallback / degraded')} value={u.data ? `${sum('fallback_calls')} / ${sum('degraded_calls')}` : '—'} />
        <Kpi icon="shield" label={L('Aniqlashtirish (xavfsizlik)', 'Уточнения (безопасность)', 'Clarify (safety)')} value={u.data ? String(sum('clarify_calls')) : '—'} />
      </div>
      <div className="bar">
        <select className="inp" value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label={L('Guruhlash', 'Группировка', 'Group by')}>
          {groups.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <input className="inp" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="from" />
        <input className="inp" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="to" />
      </div>
      <div className="card p0">
        {u.error ? (
          <div className="empty">{u.error.message}</div>
        ) : !rows.length ? (
          <div className="empty">{u.loading ? L('Yuklanmoqda…', 'Загрузка…', 'Loading…') : L('Bu davrda chaqiruv yoʻq', 'За период вызовов нет', 'No calls in this period')}</div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>{groups.find(([k]) => k === group)?.[1]}</th>
                <th>{L('Chaqiruvlar', 'Вызовы', 'Calls')}</th>
                <th className="r">{L('Xarajat', 'Расход', 'Cost')}</th>
                <th className="r">{L('Tokenlar (kirish/chiqish)', 'Токены (вход/выход)', 'Tokens (in/out)')}</th>
                <th className="r">{L('Rasmlar', 'Изображения', 'Images')}</th>
                <th className="r">{L('Zaxira', 'Резерв', 'Fallback')}</th>
                <th className="r">p95</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={(r.key ?? '') + i}>
                  <td className="mono">{r.key ?? '—'}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 90, height: 6, borderRadius: 3, background: '#E8EEE6' }}>
                        <div style={{ width: `${(r.calls / maxCalls) * 100}%`, height: '100%', borderRadius: 3, background: 'var(--brand, #1E4D3A)' }} />
                      </div>
                      {fmt(r.calls)}
                    </div>
                  </td>
                  <td className="r">{usd(r.cost_usd_micros)}</td>
                  <td className="r mono">
                    {fmt(r.input_tokens)} / {fmt(r.output_tokens)}
                  </td>
                  <td className="r">{r.images}</td>
                  <td className="r">{r.fallback_calls}</td>
                  <td className="r">{r.p95_latency_ms} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
