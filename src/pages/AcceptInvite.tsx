import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Glass } from '../components/Glass';
import { Lock } from '../components/icons';
import { supabase } from '../lib/supabase';
import { documentTitle, useTenant } from '../lib/tenant';

type Phase = 'checking' | 'ready' | 'expired' | 'done';

// Supabase redirects an invite link here with the session in the URL hash. The
// client has detectSessionInUrl enabled, so the token becomes a session and the
// invitee can set a password.
export function AcceptInvite() {
  const pageRef = useRef<HTMLDivElement>(null);
  const { config } = useTenant();
  const { branding } = config;
  const [phase, setPhase] = useState<Phase>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = documentTitle('Accept invite', config);
  }, [config]);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session) setPhase('ready');
      else setPhase('expired');
    };
    void check();
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session) setPhase('ready');
    });
    const timer = window.setTimeout(check, 2500);
    return () => {
      active = false;
      window.clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setPhase('done');
  };

  return (
    <div className="auth-page auth-glass" data-theme="dark" ref={pageRef}>
      <div className="auth-orb auth-orb-a" aria-hidden="true" />
      <div className="auth-orb auth-orb-b" aria-hidden="true" />
      <div className="auth-orb auth-orb-c" aria-hidden="true" />
      <Glass radius={22} padding="32px" elasticity={0.18} displacement={90} blur={0.08} tone="clear" mouseContainer={pageRef} measureKey={`${phase}-${error}`}>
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

          {phase === 'checking' ? (
            <>
              <div className="auth-title">Checking your invite</div>
              <div className="auth-subtitle">One moment.</div>
            </>
          ) : null}

          {phase === 'expired' ? (
            <>
              <div className="auth-title">Invite expired</div>
              <div className="auth-subtitle">This link has expired or was already used. Ask the owner for a new one.</div>
              <a className="btn btn-outline" style={{ width: '100%', justifyContent: 'center', height: 38, marginTop: 12 }} href="/">Back to sign in</a>
            </>
          ) : null}

          {phase === 'done' ? (
            <>
              <div className="auth-title">Password set</div>
              <div className="auth-subtitle">Your account is ready. Email sign-in will be switched on by the owner.</div>
              <a className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', height: 38, marginTop: 12 }} href="/">Back to the dashboard</a>
            </>
          ) : null}

          {phase === 'ready' ? (
            <>
              <div className="auth-title">Set your password</div>
              <div className="auth-subtitle">Choose a password for your account.</div>
              <form onSubmit={onSubmit}>
                <div className="form-group">
                  <label className="form-label" htmlFor="new-password">Password</label>
                  <div className="input-group">
                    <Lock className="input-icon" />
                    <input
                      id="new-password"
                      className="form-control"
                      type="password"
                      autoComplete="new-password"
                      autoFocus
                      required
                      minLength={8}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="confirm-password">Confirm password</label>
                  <div className="input-group">
                    <Lock className="input-icon" />
                    <input
                      id="confirm-password"
                      className="form-control"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                    />
                  </div>
                </div>
                {error ? <div className="auth-error" role="alert">{error}</div> : null}
                <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', height: 38, marginTop: 16 }} disabled={busy}>
                  {busy ? 'Saving…' : 'Set password'}
                </button>
              </form>
            </>
          ) : null}
        </div>
      </Glass>
    </div>
  );
}
