import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { Shell } from './components/Shell';
import { checkSession, loadSessionContext, logout, signOutAccount, type SessionContext } from './lib/auth';
import { SUPABASE_AUTH } from './lib/authMode';
import { supabase } from './lib/supabase';
import { documentTitle, TenantProvider, useTenant } from './lib/tenant';
import { DataProvider } from './lib/store';
import { Centers, centersBreadcrumb } from './pages/Centers';
import { Dashboard } from './pages/Dashboard';
import { Candidates } from './pages/Candidates';
import { Audit } from './pages/Audit';
import { Documents } from './pages/Documents';
import { Messages } from './pages/Messages';
import { Pipelines } from './pages/Pipelines';
import { Services } from './pages/Services';
import { Login } from './pages/Login';
import { AcceptInvite } from './pages/AcceptInvite';

type Auth = 'checking' | 'in' | 'out';

function Pages({ onSignOut, user }: { onSignOut: () => void; user?: { name: string; initial: string } }) {
  const location = useLocation();
  const [params] = useSearchParams();
  const { config } = useTenant();
  const breadcrumb =
    location.pathname === '/centers'
      ? centersBreadcrumb(params)
      : location.pathname === '/messages'
        ? ['Home', 'Messages']
        : location.pathname === '/pipelines'
          ? ['Home', 'Pipelines']
          : location.pathname === '/services'
            ? ['Home', 'Services']
            : location.pathname === '/candidates'
              ? ['Home', 'Candidates']
              : location.pathname === '/documents'
                ? ['Home', 'Documents']
                : location.pathname === '/audit'
                  ? ['Home', 'Audit log']
                  : ['Home', 'Dashboard'];

  useEffect(() => {
    document.title = documentTitle(breadcrumb[breadcrumb.length - 1], config);
  }, [breadcrumb, config]);

  return (
    <Shell breadcrumb={breadcrumb} onSignOut={onSignOut} user={user}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/centers" element={<Centers />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/pipelines" element={<Pipelines />} />
        <Route path="/services" element={<Services />} />
        <Route path="/candidates" element={<Candidates />} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/audit" element={<Audit />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

const shellUser = (session: SessionContext | null) => session
  ? {
      name: session.name,
      initial: session.name.trim().charAt(0).toUpperCase(),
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
      // Every role enters the tenant shell; navigation and surfaces are
      // filtered by the fresh role from /api/tenant/config. A caller is not
      // shown an owner-only link, and the server denies one typed by hand.
      setAuth('in');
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
    setAuth('in');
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
  } else {
    content = (
      <DataProvider>
        <Pages onSignOut={() => void onSignOut()} user={shellUser(session)} />
      </DataProvider>
    );
  }

  return (
    <TenantProvider ready={auth !== 'checking'} authenticated={auth === 'in'}>
      {content}
    </TenantProvider>
  );
}
