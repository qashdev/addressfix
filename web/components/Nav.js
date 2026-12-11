'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getToken, logout } from '../lib/api';

export default function Nav() {
  const path = usePathname();
  const [authed, setAuthed] = useState(false);
  useEffect(() => setAuthed(!!getToken()), [path]);

  const link = (href, label) => (
    <Link href={href} className={path === href ? 'font-medium text-stone-900' : 'hover:text-stone-900'}>{label}</Link>
  );

  return (
    <div className="flex items-center gap-5 text-sm text-stone-600">
      {link('/', 'Home')}
      {link('/demo', 'Store demo')}
      {link('/docs', 'API docs')}
      {authed && link('/dashboard', 'Dashboard')}
      {link('/admin', 'TrialShield')}
      {authed ? (
        <button className="hover:text-stone-900" onClick={() => { logout(); window.location.href = '/'; }}>Log out</button>
      ) : (
        <>
          {link('/login', 'Log in')}
          <Link href="/signup" className="btn">Sign up: 1 month free</Link>
        </>
      )}
    </div>
  );
}
