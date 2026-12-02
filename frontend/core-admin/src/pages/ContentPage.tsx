import { useEffect, useState } from 'react';
import { dt, useApi, useL, useLoad } from '../api';
import type { Staff } from '../auth/AuthContext';

type Version = { version: number; status: 'draft' | 'published' | 'retired'; body?: unknown; created_at: string; published_at: string | null };
type Admin = { key: string; draft: Version | null; published: Version | null; history: Version[] };

const TITLES: Record<string, [string, string, string]> = {
  home: ['Bosh sahifa', 'Главная', 'Home screen'],
  app_config: ['Masofaviy konfiguratsiya', 'Удалённая конфигурация', 'Remote config'],
  device_card: ['Aerogril kartasi', 'Карточка аэрогриля', 'Air fryer card'],
};

/**
 * Draft → publish editor for one Operations content document. Texts are {uz,ru,en} objects;
 * publishing fails with TRANSLATION_MISSING when a language is empty. Older versions can be republished.
 */
export function ContentPage({ docKey, toast }: { docKey: 'home' | 'app_config' | 'device_card'; staff: Staff; toast: (t: string) => void }) {
  const api = useApi();
  const L = useL();
  const doc = useLoad(() => api<Admin>(`/v1/admin/content/${docKey}`), [api, docKey]);
  const [text, setText] = useState('');
  const [parseError, setParseError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const base = doc.data?.draft ?? doc.data?.published;

  useEffect(() => {
    if (base?.body) setText(JSON.stringify(base.body, null, 2));
  }, [base?.version, base?.body]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      doc.reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    let body: unknown;
    try {
      body = JSON.parse(text);
      setParseError(undefined);
    } catch (e) {
      setParseError((e as Error).message);
      return;
    }
    void run(
      () => api(`/v1/admin/content/${docKey}/draft`, { method: 'PUT', body: { body, base_version: base?.version ?? 0 } }),
      L('Qoralama saqlandi', 'Черновик сохранён', 'Draft saved'),
    );
  };
  const t = TITLES[docKey];
  const d = doc.data;

  return (
    <>
      <div className="ph">
        <div>
          <h1>
            {L(...t)}
            <span className="ref">Operations API · {docKey}</span>
          </h1>
          <p>
            {L(
              'Qoralama ilovaga taʼsir qilmaydi, faqat nashr qilingan versiya koʻrinadi. Har bir matn uch tilda boʻlishi shart.',
              'Черновик не влияет на приложение, видна только опубликованная версия. Каждый текст обязателен на трёх языках.',
              'A draft does not affect the app; only the published version is shown. Every text needs all three languages.',
            )}
          </p>
        </div>
        <div className="acts">
          <button type="button" className="btn sec" disabled={busy || !text} onClick={save}>
            {L('Qoralamani saqlash', 'Сохранить черновик', 'Save draft')}
          </button>
          <button
            type="button"
            className="btn pri"
            disabled={busy || !d?.draft}
            onClick={() => run(() => api(`/v1/admin/content/${docKey}/publish`, { method: 'POST', body: {}, idempotent: true }), L('Nashr qilindi', 'Опубликовано', 'Published'))}
          >
            {L('Nashr qilish', 'Опубликовать', 'Publish')}
          </button>
        </div>
      </div>
      {doc.error && <div className="card empty">{doc.error.message}</div>}
      <div className="g2" style={{ gridTemplateColumns: '2fr 1fr', alignItems: 'start' }}>
        <div className="card">
          <div className="card-h">
            <h3>
              {d?.draft
                ? L(`Qoralama v${d.draft.version}`, `Черновик v${d.draft.version}`, `Draft v${d.draft.version}`)
                : L(`Nashr v${d?.published?.version ?? '—'} asosida`, `На основе v${d?.published?.version ?? '—'}`, `Based on v${d?.published?.version ?? '—'}`)}
            </h3>
            {d?.draft ? <span className="pill warn">draft</span> : <span className="pill ok">published</span>}
          </div>
          <textarea
            className="ctl mono"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            style={{
              width: '100%',
              minHeight: 520,
              background: '#fff',
              color: 'var(--fg, #14231B)',
              fontSize: 12.5,
              lineHeight: 1.5,
              border: '1px solid #D7DFD7',
              borderRadius: 12,
              padding: 12,
            }}
            aria-label="JSON"
          />
          {parseError && (
            <div className="pill err" style={{ marginTop: 8 }}>
              JSON: {parseError}
            </div>
          )}
        </div>
        <div className="card p0">
          <div className="card-h" style={{ padding: '16px 18px 0' }}>
            <h3>{L('Versiyalar', 'Версии', 'Versions')}</h3>
          </div>
          <table className="tbl">
            <tbody>
              {(d?.history ?? []).map((v) => (
                <tr key={v.version}>
                  <td className="mono">v{v.version}</td>
                  <td>
                    <span className={`pill ${v.status === 'published' ? 'ok' : v.status === 'draft' ? 'warn' : 'mute'}`}>{v.status}</span>
                  </td>
                  <td className="sub">{dt(v.published_at ?? v.created_at)}</td>
                  <td className="r">
                    {v.status === 'retired' && (
                      <button
                        type="button"
                        className="btn ghost sm"
                        disabled={busy}
                        onClick={() =>
                          window.confirm(L(`v${v.version} ni qayta nashr qilamizmi?`, `Опубликовать v${v.version} снова?`, `Republish v${v.version}?`)) &&
                          run(
                            () => api(`/v1/admin/content/${docKey}/versions/${v.version}/publish`, { method: 'POST', body: {}, idempotent: true }),
                            L('Qaytarildi', 'Возвращено', 'Rolled back'),
                          )
                        }
                      >
                        {L('Qaytarish', 'Вернуть', 'Roll back')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
