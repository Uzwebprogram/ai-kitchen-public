import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth, type Staff } from './auth/AuthContext';
import { SECTION_PERMS } from './auth/roles';
import { LoginPage } from './pages/LoginPage';
import { NoAccess } from './pages/NoAccess';
import { PrototypePage } from './pages/PrototypePage';
import { RecipesPage } from './pages/RecipesPage';
import { AccountCommercePage } from './pages/AccountCommercePage';
import { ContentPage } from './pages/ContentPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { TicketsPage } from './pages/TicketsPage';
import { WaitlistPage } from './pages/WaitlistPage';
import { AiConfigsPage } from './pages/AiConfigsPage';
import { UsersPage } from './pages/UsersPage';
import { AiUsagePage } from './pages/AiUsagePage';

/** Live pages against the backend; anything else renders the prototype. */
function livePage(id: string, staff: Staff, toast: (t: string) => void) {
  const p = { staff, toast };
  switch (id) {
    case 'users':
      return <UsersPage {...p} />;
    case 'recipes':
      return <RecipesPage {...p} />;
    case 'account':
      return <AccountCommercePage {...p} />;
    case 'tickets':
      return <TicketsPage {...p} />;
    case 'waitlist':
      return <WaitlistPage {...p} />;
    case 'notif':
      return <NotificationsPage {...p} />;
    case 'cms-home':
      return <ContentPage key="home" docKey="home" {...p} />;
    case 'cms-remote':
      return <ContentPage key="app_config" docKey="app_config" {...p} />;
    case 'ai-release':
      return <AiConfigsPage {...p} />;
    case 'cost':
      return <AiUsagePage />;
    case 'fryer-card':
      return <ContentPage key="device_card" docKey="device_card" {...p} />;
    default:
      return null;
  }
}
import { bindHost, getState, initState, ME, PAGES, ROLES } from './prototype/engine.generated.js';
import { canOpen, LIVE_PAGES, sectionOf } from './shell/access';
import { Icon } from './shell/Icon';
import { Shell } from './shell/Shell';
import { useT } from './i18n';

const SELF = '__SELF__';

/** Points the prototype's permission checks (locked buttons) at the signed-in staff member. */
function usePrototypeRole(staff: Staff) {
  // Synchronous: page renderers read this state during the first render.
  useMemo(() => {
    initState();
    ROLES[SELF] = {
      n: staff.roles.join(', ') || '—',
      all: staff.all ? 1 : 0,
      p: [...staff.permissions],
    };
    ME[SELF] = staff.name;
    getState().role = SELF;
    return staff;
  }, [staff]);
}

function parseParams(search: string): Record<string, unknown> {
  const raw = new URLSearchParams(search).get('p');
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function PageRoute({ staff }: { staff: Staff }) {
  const { pageId = 'dash' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { tn } = useT();
  const [tick, setTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const params = parseParams(location.search);

  const go = useCallback(
    (id: string, p: Record<string, unknown>) => {
      if (id === 'login' || id === 'twofa') return; // handled by Keycloak
      const q = Object.keys(p).length ? `?p=${encodeURIComponent(JSON.stringify(p))}` : '';
      navigate(`/${id}${q}`);
    },
    [navigate],
  );

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    bindHost({ go, redraw: () => setTick((n) => n + 1), toast: showToast });
    return () => window.clearTimeout(toastTimer.current);
  }, [go, showToast]);

  const live = LIVE_PAGES[pageId];
  const page = PAGES[pageId];
  if (!live && (!page || page.solo)) return <Navigate to="/dash" replace />;
  const section = sectionOf(pageId);
  const allowed = canOpen(staff, pageId);

  return (
    <Shell
      staff={staff}
      section={section}
      crumb={(live ? ['Core Admin', live.title] : (page.cr ?? ['Core Admin', page.t])).map((c, i, a) =>
        i === a.length - 1 ? tn(pageId, c) : tn(i === 0 ? c : sectionOf(pageId), c),
      )}
      demo={allowed && !live}
      mini={getState().mini}
      onToggleMini={() => {
        getState().mini = !getState().mini;
        setTick((n) => n + 1);
      }}
      onLogout={logout}
      overlay={
        toast ? (
          <div className="toast" role="status">
            <Icon name="check" size={16} stroke={2.6} />
            {toast}
          </div>
        ) : null
      }
    >
      {allowed && live ? (
        livePage(pageId, staff, showToast)
      ) : allowed ? (
        <PrototypePage id={pageId} params={params} tick={tick} onGo={go} />
      ) : (
        <NoAccess need={SECTION_PERMS[section]} roles={staff.roles} />
      )}
    </Shell>
  );
}

function SignedIn({ staff }: { staff: Staff }) {
  usePrototypeRole(staff);
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dash" replace />} />
      <Route path="/:pageId" element={<PageRoute staff={staff} />} />
      <Route path="*" element={<Navigate to="/dash" replace />} />
    </Routes>
  );
}

export default function App() {
  const auth = useAuth();
  if (auth.status === 'loading') return <LoginPage onLogin={() => undefined} busy />;
  if (auth.status === 'error') return <LoginPage onLogin={auth.login} error />;
  if (auth.status === 'signedOut') return <LoginPage onLogin={auth.login} />;
  return <SignedIn staff={auth.staff} />;
}
