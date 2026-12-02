import { Link } from 'react-router-dom';
import { Icon } from '../shell/Icon';
import { useT } from '../i18n';

export function NoAccess({ need, roles }: { need?: string[]; roles: string[] }) {
  const { t } = useT();
  return (
    <div className="card" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 520 }}>
      <div className="empty" style={{ maxWidth: 460 }}>
        <div style={{ width: 96, height: 96, borderRadius: 30, background: 'var(--red-bg)', color: 'var(--red)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock" size={44} stroke={1.6} />
        </div>
        <h2 style={{ fontSize: 22, color: 'var(--fg)' }}>{t('denied.title')}</h2>
        <p style={{ lineHeight: 1.6 }}>
          {need?.length ? <>{t('denied.need', { perm: need.join(t('denied.or')) })} </> : null}
          {t('denied.roles', { roles: roles.length ? roles.join(', ') : t('denied.none') })}
        </p>
        <div className="bar" style={{ justifyContent: 'center' }}>
          <Link className="btn sec" to="/dash">
            {t('denied.back')}
          </Link>
        </div>
      </div>
    </div>
  );
}
