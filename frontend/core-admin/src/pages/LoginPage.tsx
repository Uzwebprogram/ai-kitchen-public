import { Icon } from '../shell/Icon';
import { LangSwitch, useT } from '../i18n';

export function LoginPage({ onLogin, error, busy }: { onLogin: () => void; error?: boolean; busy?: boolean }) {
  const { t } = useT();
  return (
    <div className="scrn solo">
      <div className="auth">
        <div className="auth-l">
          <div
            className="ring"
            style={{ position: 'absolute', right: -120, bottom: -140, width: 460, height: 460, borderRadius: '50%', border: '70px solid rgba(125,194,67,.12)' }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="pb-logo" style={{ background: 'var(--lime)', color: 'var(--brand-d)' }}>
              <Icon name="chef" size={22} stroke={2.1} />
            </span>
            <div>
              <b style={{ fontFamily: 'Poppins', fontSize: 18 }}>AI Kitchen</b>
              <div style={{ color: '#9FC0AE', fontSize: 13 }}>Core Admin</div>
            </div>
          </div>
          <div style={{ maxWidth: 440, position: 'relative' }}>
            <h2 style={{ fontSize: 34, lineHeight: 1.2, color: '#fff' }}>{t('login.hero')}</h2>
            <p style={{ color: '#BFD8C9', marginTop: 14, lineHeight: 1.6 }}>{t('login.heroText')}</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 22, flexWrap: 'wrap' }}>
              {[t('login.pill.rbac'), t('login.pill.mfa'), t('login.pill.audit')].map((label) => (
                <span key={label} className="pill" style={{ background: 'rgba(255,255,255,.1)', color: '#fff', padding: '6px 12px' }}>
                  <Icon name="check" size={13} stroke={2.6} />
                  {label}
                </span>
              ))}
            </div>
          </div>
          <div style={{ color: '#9FC0AE', fontSize: 12 }}>{t('login.staffOnly')}</div>
        </div>
        <div className="auth-r" style={{ position: 'relative' }}>
          <div style={{ position: 'absolute', top: 24, right: 28 }}>
            <LangSwitch />
          </div>
          <div style={{ width: 400, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <h1 style={{ fontSize: 28 }}>{t('login.title')}</h1>
              <p className="fg2" style={{ marginTop: 6, lineHeight: 1.5 }}>
                {t('login.sub')}
              </p>
            </div>
            <button type="button" className="btn pri" style={{ height: 46 }} onClick={onLogin} disabled={busy}>
              <Icon name="key" size={16} />
              {busy ? t('login.loading') : t('login.button')}
            </button>
            {error && (
              <div className="callout err">
                <Icon name="alert" size={18} />
                <div>{t('login.error')}</div>
              </div>
            )}
            <div className="callout mute">
              <Icon name="shield" size={18} />
              <div>{t('login.note')}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
