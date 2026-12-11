'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, setToken } from '../../lib/api';

export default function Login() {
  const router = useRouter();
  const [f, setF] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { setToken((await api('/auth/login', { body: f })).token); router.push('/dashboard'); }
    catch (err) { setError(err.message); }
  };
  return (
    <form onSubmit={submit} className="card mx-auto max-w-sm space-y-4">
      <h1 className="text-xl font-semibold">Log in</h1>
      <input className="input" type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <input className="input" type="password" placeholder="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <button className="btn w-full">Log in</button>
      <p className="text-center text-sm text-stone-600">New here? <Link href="/signup" className="font-medium text-brand underline">Sign up — 1 month free</Link></p>
    </form>
  );
}
