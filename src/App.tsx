import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { Shell } from './components/Shell';
import { checkSession, logout } from './lib/auth';
import { DataProvider } from './lib/store';
import { Centers, centersBreadcrumb } from './pages/Centers';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';

type Auth = 'checking' | 'in' | 'out';

function Pages({ onSignOut }: { onSignOut: () => void }) {
  const location = useLocation();
  const [params] = useSearchParams();
  const breadcrumb = location.pathname === '/centers' ? centersBreadcrumb(params) : ['Home', 'Dashboard'];

  useEffect(() => {
    document.title = `${breadcrumb[breadcrumb.length - 1]} | Keystone CRM`;
  }, [breadcrumb]);

  return (
    <Shell breadcrumb={breadcrumb} onSignOut={onSignOut}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/centers" element={<Centers />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

export function App() {
  const [auth, setAuth] = useState<Auth>('checking');

  useEffect(() => {
    void checkSession().then((ok) => setAuth(ok ? 'in' : 'out'));
  }, []);

  const onSignOut = useCallback(() => {
    void logout().then(() => setAuth('out'));
  }, []);

  if (auth === 'checking') return <div className="boot" role="status" aria-label="Loading" />;
  if (auth === 'out') return <Login onSuccess={() => setAuth('in')} />;
  return (
    <DataProvider>
      <Pages onSignOut={onSignOut} />
    </DataProvider>
  );
}
