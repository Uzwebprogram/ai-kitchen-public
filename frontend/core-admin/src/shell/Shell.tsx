import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Staff } from '../auth/AuthContext';
import { config } from '../config';
import { NAV, ROLES } from '../prototype/engine.generated.js';
import { canOpen } from './access';
import { Icon } from './Icon';
import { LangSwitch, useT } from '../i18n';

const AV = ['#2A6A50', '#4E8F22', '#1F5FA8', '#8A5300', '#7A4FA0', '#B83232', '#14705F', '#56675E'];

export function Avatar({ name, cls = '' }: { name: string; cls?: string }) {
  const ini =
    name
      .split(/\s+/)
      .map((x) => x[0] ?? '')
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?';
  const c = AV[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AV.length];
  return (
    <span className={`av ${cls}`} style={{ background: c }}>
      {ini}
    </span>
  );
}

export function Shell(props: {
  staff: Staff;
  section: string;
  crumb: string[];
  demo?: boolean;
  mini: boolean;
  onToggleMini: () => void;
  onLogout: () => void;
  children: ReactNode;
  overlay?: ReactNode;
}) {
  const { staff, section, crumb, demo, mini, onToggleMini, onLogout, children, overlay } = props;
  const [menu, setMenu] = useState(false);
  const { t, tn } = useT();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const roleLabel = staff.roles.length ? staff.roles.join(', ') : t('shell.noRole');
  const groups = NAV.map(([g, items]) => [g, items.filter(([id]) => canOpen(staff, id))] as const).filter(([, items]) => items.length);
  const envCls = config.env === 'PRODUCTION' ? 'env' : 'env stg';

  return (
    <div className={`scrn ${mini ? 'mini' : ''}`}>
      <aside className="sb" aria-label={t('shell.menu')}>
        <div className="sb-logo">
          <span className="lg">
            <Icon name="chef" size={20} stroke={2.1} />
          </span>
          <div>
            <b>AI Kitchen</b>
            <small>Core Admin</small>
          </div>
        </div>
        <button
          type="button"
          className="sb-col"
          onClick={onToggleMini}
          title={mini ? t('shell.expand') : t('shell.collapse')}
          aria-label={mini ? t('shell.expand') : t('shell.collapse')}
        >
          <Icon name={mini ? 'chev' : 'back'} size={14} stroke={2.4} />
        </button>
        {groups.map(([g, items]) => (
          <div key={g} role="group" aria-label={tn(g, g)}>
            <div className="sb-g">{tn(g, g)}</div>
            {items.map(([id, icon, title, extra]) => (
              <Link key={id} to={`/${id}`} className={`sb-it ${id === section ? 'on' : ''}`} title={tn(id, title)} aria-current={id === section ? 'page' : undefined}>
                <span className="ib">
                  <Icon name={icon} size={15} />
                </span>
                <span className="lb">{tn(id, title)}</span>
                {extra === 'post' ? <span className="tag">{tn('keyin', 'keyin')}</span> : extra ? <span className="cnt">{extra}</span> : null}
              </Link>
            ))}
          </div>
        ))}
        <div className="sb-promo">
          <b>{t('shell.pilot')}</b>
          <span>{t('shell.pilotText')}</span>
        </div>
        <div className="sb-foot">
          <Avatar name={staff.name} />
          <div>
            <b>{staff.name}</b>
            <span className="mono" style={{ fontSize: 10.5 }}>
              {roleLabel}
            </span>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="tb">
          <nav className="crumb" aria-label="Breadcrumb">
            {crumb.map((c, i) =>
              i === crumb.length - 1 ? (
                <b key={i}>{c}</b>
              ) : (
                <span key={i} style={{ display: 'contents' }}>
                  <span>{c}</span>
                  <Icon name="chev" size={13} />
                </span>
              ),
            )}
          </nav>
          {demo && (
            <span className="pill warn" title={t('shell.demoHint')}>
              {t('shell.demo')}
            </span>
          )}
          <div className="srch">
            <Icon name="search" size={16} />
            {t('shell.search')}
            <kbd>⌘K</kbd>
          </div>
          <span className={envCls} title={t('shell.env')}>
            {config.env}
          </span>
          <LangSwitch />
          <Link className="tb-ic" to="/errors" aria-label={t('shell.alerts')}>
            <Icon name="bell" size={18} />
          </Link>
          <div ref={menuRef} style={{ position: 'relative' }}>
            <button type="button" className="me" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}>
              <Avatar name={staff.name} />
              <span style={{ textAlign: 'left' }}>
                <b>{staff.name}</b>
                <small>{staff.roles[0] ? (ROLES[staff.roles[0]]?.n ?? staff.roles[0]) : '—'}</small>
              </span>
            </button>
            {menu && (
              <div className="menu-pop" role="menu">
                <div className="menu-h">
                  <b>{staff.name}</b>
                  <span className="mono sm muted">{staff.username}</span>
                  {staff.email && <span className="sm fg2">{staff.email}</span>}
                  <span className="sm fg2">
                    {t('shell.roles')}: {roleLabel}
                  </span>
                </div>
                <button type="button" role="menuitem" className="menu-it" onClick={onLogout}>
                  <Icon name="logout" size={16} />
                  {t('shell.logout')}
                </button>
              </div>
            )}
          </div>
        </header>
        <div className="ct">{children}</div>
        {overlay}
      </div>
    </div>
  );
}
