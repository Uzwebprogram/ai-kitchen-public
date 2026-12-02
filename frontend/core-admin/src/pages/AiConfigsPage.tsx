import { useEffect, useState } from 'react';
import { dt, hasRole, useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';

type Feature = 'scan.products' | 'cooking.step';
type Config = {
  feature: Feature;
  version: number;
  status: 'draft' | 'published' | 'retired';
  provider: string;
  model: string;
  fallback: { provider: string; model: string } | null;
  prompt: { version: string; system: { uz: string; ru: string; en: string } };
  params: Record<string, unknown>;
  pricing: Record<string, unknown>;
  created_at?: string;
  published_at?: string | null;
};
type Evaluation = {
  id: string;
  version: number;
  passed: boolean;
  results: Record<string, { cases: number; passed: number; rate: number }>;
  failures: { case: string; lang: string; reason?: string }[];
  threshold: number;
  created_at?: string;
};
type Detail = { feature: Feature; versions: Config[]; evaluations: Evaluation[] };

const FEATURES: Feature[] = ['scan.products', 'cooking.step'];
// AI Core roles (docs/handoff/ai-core.md)
const EDIT = ['SUPER_ADMIN', 'AI_MANAGER', 'AI_ENGINEER'];
const PUBLISH = ['SUPER_ADMIN', 'AI_MANAGER'];

/** AI model configurations: draft → per-language evaluation → publish, with rollback (AI Core admin API). */
export function AiConfigsPage({ staff, toast }: { staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const [feature, setFeature] = useState<Feature>('scan.products');
  const d = useLoad(() => api<Detail>(`/v1/admin/ai/configs/${feature}`), [api, feature]);
  // Overview of every feature's published and draft version for the tabs.
  const overview = useLoad(() => api<{ items: { feature: Feature; published: Config | null; draft: Config | null }[] }>('/v1/admin/ai/configs'), [api, d.data]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const canEdit = hasRole(staff.roles, EDIT);
  const canPublish = hasRole(staff.roles, PUBLISH);
  const versions = d.data?.versions ?? [];
  const draft = versions.find((v) => v.status === 'draft');
  const published = versions.find((v) => v.status === 'published');
  const base = draft ?? published;
  const evalOf = (v: number) => d.data?.evaluations.find((e) => e.version === v);

  useEffect(() => {
    if (!base) return;
    const { provider, model, fallback, prompt, params, pricing } = base;
    setText(JSON.stringify({ provider, model, fallback, prompt, params, pricing }, null, 2));
  }, [base?.feature, base?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      d.reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch (e) {
      toast(`JSON: ${(e as Error).message}`);
      return;
    }
    void run(
      () => api(`/v1/admin/ai/configs/${feature}/draft`, { method: 'PUT', body: { ...body, base_version: base?.version ?? 0 } }),
      L('Qoralama saqlandi', 'Черновик сохранён', 'Draft saved'),
    );
  };
  const evaluate = (v: number) =>
    run(
      () => api(`/v1/admin/ai/configs/${feature}/versions/${v}/evaluations`, { method: 'POST', body: {}, idempotent: true }),
      L('Sinov tugadi', 'Проверка завершена', 'Evaluation finished'),
    );
  const publish = (v: number) =>
    run(() => api(`/v1/admin/ai/configs/${feature}/versions/${v}/publish`, { method: 'POST', body: {}, idempotent: true }), L('Nashr qilindi', 'Опубликовано', 'Published'));

  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L('AI konfiguratsiyalar', 'Конфигурации AI', 'AI configurations')}
            <span className="ref">AI Core</span>
          </h1>
          <p>
            {L(
              'Qoralama → har til uchun sinov → nashr. Sinovdan oʻtmagan versiya nashr qilinmaydi; avvalgi versiyaga qaytish sinovsiz.',
              'Черновик → проверка по каждому языку → публикация. Без пройденной проверки публикация невозможна; откат к прежней версии — без проверки.',
              'Draft → evaluation per language → publish. A version without a passing run cannot be published; rolling back needs none.',
            )}
          </p>
        </div>
        <div className="acts">
          <button type="button" className="btn sec" disabled={!canEdit || busy || !text} onClick={save}>
            {L('Qoralamani saqlash', 'Сохранить черновик', 'Save draft')}
          </button>
        </div>
      </div>
      <div className="tabs">
        {FEATURES.map((f) => (
          <span key={f} role="button" tabIndex={0} className={`tab ${feature === f ? 'on' : ''}`} onClick={() => setFeature(f)}>
            {f === 'scan.products' ? L('Skanerlash', 'Сканирование', 'Scanning') : L('Pishirish qadami', 'Шаг готовки', 'Cooking step')}
            <span className="cnt mono">
              {(() => {
                const o = overview.data?.items.find((x) => x.feature === f);
                return o ? `v${o.published?.version ?? '—'}${o.draft ? ` · draft v${o.draft.version}` : ''}` : f;
              })()}
            </span>
          </span>
        ))}
      </div>
      {d.error && <div className="card empty">{d.error.message}</div>}
      <div className="g2" style={{ gridTemplateColumns: '3fr 2fr', alignItems: 'start' }}>
        <div className="card">
          <div className="card-h">
            <h3>
              {draft
                ? L(`Qoralama v${draft.version}`, `Черновик v${draft.version}`, `Draft v${draft.version}`)
                : L(`Nashr v${published?.version ?? '—'} asosida`, `На основе v${published?.version ?? '—'}`, `Based on v${published?.version ?? '—'}`)}
            </h3>
            <span className="sub">
              {L('Provayder hozircha faqat mock (D02 dan keyin haqiqiysi)', 'Пока только провайдер mock (реальный — после D02)', 'Only the mock provider until D02')}
            </span>
          </div>
          <textarea
            className="ctl mono"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={!canEdit}
            style={{ width: '100%', minHeight: 460, background: '#fff', fontSize: 12.5, lineHeight: 1.5, border: '1px solid #D7DFD7', borderRadius: 12, padding: 12 }}
            aria-label="JSON"
          />
        </div>
        <div className="card p0">
          <div className="card-h" style={{ padding: '16px 18px 0' }}>
            <h3>{L('Versiyalar', 'Версии', 'Versions')}</h3>
          </div>
          <table className="tbl">
            <tbody>
              {versions.map((v) => {
                const ev = evalOf(v.version);
                const retiredWasPublished = v.status === 'retired' && !!v.published_at;
                return (
                  <tr key={v.version}>
                    <td className="mono">v{v.version}</td>
                    <td>
                      <span className={`pill ${v.status === 'published' ? 'ok' : v.status === 'draft' ? 'warn' : 'mute'}`}>{v.status}</span>
                      <div className="sub mono">
                        {v.provider}/{v.model}
                      </div>
                    </td>
                    <td>
                      {ev ? (
                        <div>
                          <span className={`pill ${ev.passed ? 'ok' : 'err'}`}>{ev.passed ? L('oʻtdi', 'пройдена', 'passed') : L('oʻtmadi', 'не пройдена', 'failed')}</span>
                          <div className="sub">
                            {Object.entries(ev.results)
                              .map(([lang, r]) => `${lang.toUpperCase()} ${Math.round(r.rate * 100)}%`)
                              .join(' · ')}{' '}
                            (≥{Math.round(ev.threshold * 100)}%)
                          </div>
                        </div>
                      ) : (
                        <span className="sub">{L('sinov yoʻq', 'нет проверки', 'no run')}</span>
                      )}
                    </td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      {v.status !== 'published' && (
                        <button type="button" className="btn ghost sm" disabled={!canEdit || busy} onClick={() => evaluate(v.version)}>
                          {L('Sinash', 'Проверить', 'Evaluate')}
                        </button>
                      )}
                      {(v.status === 'draft' || retiredWasPublished) && (
                        <button
                          type="button"
                          className="btn pri sm"
                          disabled={!canPublish || busy}
                          onClick={() => window.confirm(L(`v${v.version} ni nashr qilamizmi?`, `Опубликовать v${v.version}?`, `Publish v${v.version}?`)) && publish(v.version)}
                        >
                          {retiredWasPublished ? L('Qaytarish', 'Откатить', 'Roll back') : L('Nashr', 'Опубликовать', 'Publish')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(() => {
            const failed = d.data?.evaluations.find((e) => !e.passed);
            return failed && failed.failures.length ? (
              <div style={{ padding: 16 }}>
                <div className="sub">{L(`v${failed.version} xatolari`, `Ошибки v${failed.version}`, `v${failed.version} failures`)}</div>
                {failed.failures.slice(0, 8).map((f, i) => (
                  <div key={i} className="sub mono">
                    {f.lang} · {f.case} {f.reason ? `· ${f.reason}` : ''}
                  </div>
                ))}
              </div>
            ) : null;
          })()}
          {base?.published_at && (
            <div className="sub" style={{ padding: '0 16px 16px' }}>
              {L('Nashr', 'Опубликовано', 'Published')}: {dt(base.published_at)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
