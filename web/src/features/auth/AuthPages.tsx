import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';
import { useAccount, useAuth } from './AuthContext';

export function Home() {
  const { account, loading, config } = useAuth();
  if (loading) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (account) return <Navigate to="/games" replace />;
  return <Navigate to={config?.needs_setup ? '/register' : '/login'} replace />;
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-sm text-red-400">
      {text}
    </p>
  ) : null;
}

export function LoginPage() {
  const { signedIn, config } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.login(email, password);
      signedIn(r.account);
      navigate('/games');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>
          {config?.needs_setup ? (
            <>
              This server has no admin yet. <Link to="/register" className="underline">Set it up</Link> with the setup code from the server log.
            </>
          ) : (
            <>
              New here? <Link to="/register" className="underline">Register</Link> with the game code you were given.
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Problem text={error} />
          <Button type="submit" disabled={busy}>
            Sign in
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function RegisterPage() {
  const { signedIn, config } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState(params.get('code') ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setup = config?.needs_setup === true;
  const codeOptional = config?.registration === 'open' && !setup;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.register({ email, nickname, password, code: code.trim() === '' ? null : code });
      signedIn(r.account);
      navigate(r.joined_game_id ? `/games/${r.joined_game_id}` : r.account.is_admin ? '/admin' : '/games');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{setup ? 'Set up Cosmica' : 'Register'}</CardTitle>
        <CardDescription>
          {setup
            ? 'This server has no admin yet. Enter the one-time setup code from the server log (or server-data/setup-code.txt) to become the admin.'
            : config?.registration === 'closed'
              ? 'Registration is closed. Ask an admin for an account.'
              : codeOptional
                ? 'Make an account. A game code is optional.'
                : 'Enter the game code your host gave you. It also puts you in that game.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <Field label={setup ? 'Setup code' : 'Game code'} htmlFor="code" hint={setup ? 'Like K7Q4-9XMB-... in four groups' : 'Like K7Q4-9XMB'}>
            <Input id="code" autoComplete="off" autoCapitalize="characters" required={!codeOptional} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="Email" htmlFor="email" hint="Only you and the admins see it. Other players see your nickname.">
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Nickname" htmlFor="nickname" hint="3 to 24 characters.">
            <Input id="nickname" autoComplete="nickname" required minLength={3} maxLength={24} value={nickname} onChange={(e) => setNickname(e.target.value)} />
          </Field>
          <Field label="Password" htmlFor="password" hint="At least 10 characters.">
            <Input id="password" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Problem text={error} />
          <Button type="submit" disabled={busy}>
            {setup ? 'Create the admin account' : 'Register'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function AccountPage() {
  const { refresh } = useAuth();
  const account = useAccount();
  const [nickname, setNickname] = useState(account.nickname);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);


  async function run(action: () => Promise<unknown>, done: string) {
    setError(null);
    setMessage(null);
    try {
      await action();
      await refresh();
      setMessage(done);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
          <CardDescription>{account.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api.changeNickname(nickname), 'Nickname changed.');
            }}
          >
            <Field label="Nickname" htmlFor="nickname">
              <Input id="nickname" value={nickname} minLength={3} maxLength={24} onChange={(e) => setNickname(e.target.value)} />
            </Field>
            <Button type="submit">Change nickname</Button>
          </form>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api.changePassword(current, next);
                setCurrent('');
                setNext('');
              }, 'Password changed. Your other sessions were signed out.');
            }}
          >
            <Field label="Current password" htmlFor="current">
              <Input id="current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
            <Field label="New password" htmlFor="new" hint="At least 10 characters.">
              <Input id="new" type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
            </Field>
            <Button type="submit">Change password</Button>
          </form>
          <Problem text={error} />
          {message && <p role="status" className="text-sm text-emerald-400">{message}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
