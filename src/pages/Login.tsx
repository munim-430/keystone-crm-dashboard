import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Glass } from '../components/Glass';
import { Lock, Mail } from '../components/icons';
import { login, signInWithAccount } from '../lib/auth';
import { SUPABASE_AUTH } from '../lib/authMode';
import { documentTitle, useTenant } from '../lib/tenant';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [params] = useSearchParams();
  const { config } = useTenant();
  const { branding } = config;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = documentTitle('Sign in', config);
  }, [config]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    const result = SUPABASE_AUTH ? await signInWithAccount(email, password) : await login(password);
    setBusy(false);
    if (result.ok) {
      if (SUPABASE_AUTH) onSuccess();
      else {
        const next = params.get('next');
        if (next && next.startsWith('/') && !next.startsWith('//')) window.location.assign(next);
        else onSuccess();
      }
    } else {
      setError(result.error ?? 'Sign-in failed.');
      setPassword('');
    }
  };

  return (
    <div className="auth-page auth-glass" data-theme="dark" ref={pageRef}>
      <div className="auth-orb auth-orb-a" aria-hidden="true" />
      <div className="auth-orb auth-orb-b" aria-hidden="true" />
      <div className="auth-orb auth-orb-c" aria-hidden="true" />
      <Glass radius={22} padding="32px" elasticity={0.18} displacement={90} blur={0.08} tone="clear" mouseContainer={pageRef} measureKey={error}>
        <div className="auth-card in-glass">
          <div className="auth-brand">
            {branding.logo ? (
              <>
                <img className="auth-logo" src={branding.logo} alt={branding.brandName} />
                <span className="auth-suffix">CRM</span>
              </>
            ) : (
              <span className="auth-brand-name">{branding.brandName}</span>
            )}
          </div>

          <div className="auth-title">Welcome back</div>
          <div className="auth-subtitle">Sign in to continue to your dashboard.</div>

          <form onSubmit={onSubmit}>
            {SUPABASE_AUTH ? (
              <div className="form-group">
                <label className="form-label" htmlFor="email">Email</label>
                <div className="input-group">
                  <Mail className="input-icon" />
                  <input
                    type="email"
                    id="email"
                    className="form-control"
                    placeholder="you@example.com"
                    autoComplete="email"
                    autoFocus
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
              </div>
            ) : null}
            <div className="form-group">
              <label className="form-label" htmlFor="password">Password</label>
              <div className="input-group">
                <Lock className="input-icon" />
                <input
                  type="password"
                  id="password"
                  className="form-control"
                  placeholder="••••••"
                  autoComplete="current-password"
                  autoFocus={!SUPABASE_AUTH}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                />
              </div>
            </div>

            {error ? <div className="auth-error" id="login-error" role="alert">{error}</div> : null}

            <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', height: 38, marginTop: 16 }} disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="auth-footer">Owner view · live, read-only Supabase data</div>
        </div>
      </Glass>
    </div>
  );
}
