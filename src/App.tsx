import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { Shell } from './components/Shell';
import { checkSession, loadSessionContext, logout, signOutAccount, type SessionContext } from './lib/auth';
import { SUPABASE_AUTH } from './lib/authMode';
import { supabase } from './lib/supabase';
import { documentTitle, TenantProvider, useTenant } from './lib/tenant';
import { Glass } from './components/Glass';
import { DataProvider } from './lib/store';
import { Centers, centersBreadcrumb } from './pages/Centers';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { AcceptInvite } from './pages/AcceptInvite';

type Auth = 'checking' | 'in' | 'out' | 'forbidden';

function Pages({ onSignOut, user }: { onSignOut: () => void; user?: { name: string; role: string; initial: string } }) {
  const location = useLocation();
  const [params] = useSearchParams();
  const { config } = useTenant();
  const breadcrumb = location.pathname === '/centers' ? centersBreadcrumb(params) : ['Home', 'Dashboard'];

  useEffect(() => {
    document.title = documentTitle(breadcrumb[breadcrumb.length - 1], config);
  }, [breadcrumb, config]);

  return (
    <Shell breadcrumb={breadcrumb} onSignOut={onSignOut} user={user}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/centers" element={<Centers />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

const shellUser = (session: SessionContext | null) => session
  ? {
      name: session.name,
      role: session.role === 'owner' ? 'Owner' : session.role === 'admin' ? 'Admin' : session.role,
      initial: session.name.trim().charAt(0).toUpperCase() || 'K',
    }
  : undefined;

export function App() {
  const location = useLocation();
  const [auth, setAuth] = useState<Auth>('checking');
  const [session, setSession] = useState<SessionContext | null>(null);

  useEffect(() => {
    if (!SUPABASE_AUTH) {
      void checkSession().then((ok) => setAuth(ok ? 'in' : 'out'));
      return;
    }
    let active = true;
    void loadSessionContext().then((context) => {
      if (!active) return;
      if (!context) {
        setAuth('out');
        return;
      }
      setSession(context);
      setAuth(context.role === 'owner' || context.role === 'admin' ? 'in' : 'forbidden');
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!next) {
        setSession(null);
        setAuth('out');
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const onSignedIn = useCallback(async () => {
    if (!SUPABASE_AUTH) {
      setAuth('in');
      return;
    }
    const context = await loadSessionContext();
    if (!context) {
      setAuth('out');
      return;
    }
    setSession(context);
    setAuth(context.role === 'owner' || context.role === 'admin' ? 'in' : 'forbidden');
  }, []);

  const onSignOut = useCallback(async () => {
    if (SUPABASE_AUTH) await signOutAccount();
    else await logout();
    setSession(null);
    setAuth('out');
  }, []);

  let content: ReactNode;
  if (location.pathname === '/accept-invite') {
    content = <AcceptInvite />;
  } else if (auth === 'checking') {
    content = <div className="boot" role="status" aria-label="Loading" />;
  } else if (auth === 'out') {
    content = <Login onSuccess={() => void onSignedIn()} />;
  } else if (auth === 'forbidden') {
    content = (
      <div className="auth-page auth-glass" data-theme="dark">
        <Glass radius={22} padding="32px" tone="clear" measureKey="forbidden">
          <div className="auth-card in-glass">
            <div className="auth-title">Owner dashboard</div>
            <div className="auth-subtitle">This dashboard is for owners and admins. Callers use the caller app.</div>
            <button type="button" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', height: 38, marginTop: 12 }} onClick={() => void onSignOut()}>
              Sign out
            </button>
          </div>
        </Glass>
      </div>
    );
  } else {
    content = (
      <DataProvider>
        <Pages onSignOut={() => void onSignOut()} user={shellUser(session)} />
      </DataProvider>
    );
  }

  return (
    <TenantProvider ready={auth !== 'checking'} authenticated={auth === 'in' || auth === 'forbidden'}>
      {content}
    </TenantProvider>
  );
}
