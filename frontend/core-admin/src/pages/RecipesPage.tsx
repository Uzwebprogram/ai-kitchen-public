import { useState } from 'react';
import { useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';
import { Icon } from '../shell/Icon';
import { useT } from '../i18n';

type AdminRecipe = {
  id: string;
  slug: string;
  name: string;
  category: { name: string };
  cuisine: 'uz' | 'int';
  minutes: number;
  level_label: string;
  kcal: number;
  allergens: { code: string; name: string }[];
  published: boolean;
  updated_at?: string;
};

// Kitchen allows publishing to these realm roles (backend/api/kitchen/src/server.ts ADMIN_PUBLISH).
const PUBLISH_ROLES = ['SUPER_ADMIN', 'ADMIN'];

/** Recipes from Kitchen (/v1/admin/recipes) with publish / unpublish. */
export function RecipesPage({ staff, toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const { lang } = useT();
  // Kitchen pages at most 50 per call; follow the cursor to show the whole catalogue.
  const list = useLoad(async () => {
    const items: AdminRecipe[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: AdminRecipe[]; next_cursor: string | null } = await api(`/v1/admin/recipes?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      items.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor && items.length < 2000);
    return { items };
  }, [api, lang]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  type Detail = AdminRecipe & {
    servings: number;
    ingredients: { position: number; name: string; quantity: number | null; unit_label: string }[];
    steps: { position: number; title: string; body: string; timer_seconds: number | null }[];
  };
  const detail = useLoad(() => (openId ? api<Detail>(`/v1/admin/recipes/${openId}`) : Promise.resolve(undefined)), [api, openId, lang]);
  const canPublish = staff.roles.some((r) => PUBLISH_ROLES.includes(r));
  const items = (list.data?.items ?? []).filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()) || r.slug.includes(q.trim().toLowerCase()));
  const published = (list.data?.items ?? []).filter((r) => r.published).length;

  const toggle = async (r: AdminRecipe) => {
    setBusy(r.id);
    try {
      await api(`/v1/admin/recipes/${r.id}`, { method: 'PATCH', body: { published: !r.published } });
      list.setData((d) => d && { items: d.items.map((x) => (x.id === r.id ? { ...x, published: !r.published } : x)) });
      toast(!r.published ? L('Nashr qilindi', 'Опубликовано', 'Published') : L('Katalogdan olindi', 'Снято с публикации', 'Unpublished'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('Retseptlar', 'Рецепты', 'Recipes')}
            <span className="ref">Kitchen API</span>
          </h1>
          <p>
            {L(
              'Katalogda faqat nashr qilingan retseptlar koʻrinadi. Har bir oʻzgarish audit jurnaliga yoziladi.',
              'В каталоге видны только опубликованные рецепты. Каждое изменение пишется в журнал аудита.',
              'Only published recipes appear in the catalog. Every change is written to the audit log.',
            )}
          </p>
        </div>
      </div>
      <div className="g4">
        <Kpi icon="chef" label={L('Nashr qilingan', 'Опубликовано', 'Published')} value={list.data ? `${published} / ${list.data.items.length}` : '—'} />
        <Kpi icon="eye" label={L('Qoralama', 'Черновики', 'Drafts')} value={list.data ? String(list.data.items.length - published) : '—'} />
        <Kpi
          icon="globe"
          label={L('Oʻzbek taomlari', 'Узбекская кухня', 'Uzbek cuisine')}
          value={list.data ? String(list.data.items.filter((r) => r.cuisine === 'uz').length) : '—'}
        />
        <Kpi icon="flag" label={L('Allergenli', 'С аллергенами', 'With allergens')} value={list.data ? String(list.data.items.filter((r) => r.allergens.length).length) : '—'} />
      </div>
      <div className="bar">
        <span className="inp w">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Retsept nomi yoki slug…', 'Название или slug…', 'Recipe name or slug…')} />
        </span>
      </div>
      <div className="card p0">
        {list.error ? (
          <div className="empty">
            {list.error.message}{' '}
            <button type="button" className="btn sec sm" onClick={list.reload}>
              {L('Qayta urinish', 'Повторить', 'Retry')}
            </button>
          </div>
        ) : list.loading && !list.data ? (
          <div className="empty">{L('Yuklanmoqda…', 'Загрузка…', 'Loading…')}</div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>{L('Retsept', 'Рецепт', 'Recipe')}</th>
                <th>{L('Kategoriya', 'Категория', 'Category')}</th>
                <th>{L('Oshxona', 'Кухня', 'Cuisine')}</th>
                <th>{L('Holat', 'Статус', 'Status')}</th>
                <th>{L('Allergenlar', 'Аллергены', 'Allergens')}</th>
                <th className="r">{L('Vaqt', 'Время', 'Time')}</th>
                <th>{L('Qiyinlik', 'Сложность', 'Level')}</th>
                <th className="r" />
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  <td onClick={() => setOpenId(openId === r.id ? null : r.id)} style={{ cursor: 'pointer' }}>
                    <div className="nm">{r.name}</div>
                    <div className="sub mono">{r.slug}</div>
                  </td>
                  <td>{r.category.name}</td>
                  <td>{r.cuisine === 'uz' ? 'UZ' : 'INT'}</td>
                  <td>
                    <span className={`pill ${r.published ? 'ok' : 'warn'}`}>
                      <span className="d" />
                      {r.published ? L('Nashr qilingan', 'Опубликован', 'Published') : L('Qoralama', 'Черновик', 'Draft')}
                    </span>
                  </td>
                  <td>{r.allergens.length ? r.allergens.map((a) => a.name).join(', ') : <span className="muted">—</span>}</td>
                  <td className="r">
                    {r.minutes} {L('daq', 'мин', 'min')}
                  </td>
                  <td>{r.level_label}</td>
                  <td className="r">
                    <button
                      type="button"
                      className={`btn sm ${r.published ? 'sec' : 'pri'}`}
                      disabled={!canPublish || busy === r.id}
                      title={canPublish ? undefined : L('Ruxsat yoʻq: SUPER_ADMIN yoki ADMIN', 'Нет доступа: SUPER_ADMIN или ADMIN', 'Not allowed: SUPER_ADMIN or ADMIN')}
                      onClick={() => toggle(r)}
                    >
                      {!canPublish && <Icon name="lock" size={14} />}
                      {r.published ? L('Olib tashlash', 'Снять', 'Unpublish') : L('Nashr qilish', 'Опубликовать', 'Publish')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {openId && detail.data && (
        <div className="card">
          <div className="card-h">
            <h3>
              {detail.data.name} · {detail.data.servings} {L('porsiya', 'порций', 'servings')} · {detail.data.kcal} kcal
            </h3>
            <button type="button" className="btn ghost sm" onClick={() => setOpenId(null)}>
              ✕
            </button>
          </div>
          <div className="g2" style={{ alignItems: 'start' }}>
            <div>
              <div className="sub" style={{ marginBottom: 6 }}>
                {L('Masalliqlar', 'Ингредиенты', 'Ingredients')}
              </div>
              {detail.data.ingredients.map((x) => (
                <div key={x.position} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #E8EEE6' }}>
                  <span>{x.name}</span>
                  <span className="mono">
                    {x.quantity ?? ''} {x.unit_label}
                  </span>
                </div>
              ))}
            </div>
            <div>
              <div className="sub" style={{ marginBottom: 6 }}>
                {L('Qadamlar', 'Шаги', 'Steps')}
              </div>
              {detail.data.steps.map((x) => (
                <div key={x.position} style={{ padding: '6px 0', borderBottom: '1px solid #E8EEE6' }}>
                  <b>
                    {x.position}. {x.title}
                  </b>
                  {x.timer_seconds ? (
                    <span className="pill line" style={{ marginLeft: 8 }}>
                      {Math.round(x.timer_seconds / 60)} {L('daq', 'мин', 'min')}
                    </span>
                  ) : null}
                  <div className="sub">{x.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function Kpi({ icon, label, value, sub }: { icon: string; label: string; value: string; sub?: string }) {
  return (
    <div className="card kpi">
      <span className="l">
        <Icon name={icon} size={15} />
        {label}
      </span>
      <span className="v">{value}</span>
      <span className="f">
        <span />
        <span>{sub ?? ''}</span>
      </span>
    </div>
  );
}
