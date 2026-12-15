import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { ErrorBox, Field } from '../ui';

const DEMO = ['admin', 'reception', 'doctor', 'nurse', 'billing'];

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate((location.state as { from?: string } | null)?.from ?? '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login-art">
        <div className="brand"><span className="brand-mark" aria-hidden>✚</span>HIMS</div>
        <div>
          <h1>Every patient, from front desk to discharge.</h1>
          <ol>
            <li>Register and book</li>
            <li>Consult</li>
            <li>Admit and allocate a bed</li>
            <li>Bill and collect</li>
            <li>Discharge and release the bed</li>
          </ol>
        </div>
        <small>Demo system with fictional data. Not for clinical use.</small>
      </section>
      <section className="login-form">
        <form onSubmit={submit} noValidate={false}>
          <h2>Staff log in</h2>
          <ErrorBox error={error} />
          <Field label="Email" id="email">
            <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" id="password">
            <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
          <div className="demo-logins">
            Demo accounts (password <strong>Demo@1234</strong>):{' '}
            {DEMO.map((r, i) => (
              <span key={r}>
                <button type="button" onClick={() => { setEmail(`${r}@hims.demo`); setPassword('Demo@1234'); }}>{r}</button>
                {i < DEMO.length - 1 ? ', ' : ''}
              </span>
            ))}
          </div>
        </form>
      </section>
    </div>
  );
}
