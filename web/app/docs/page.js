'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getToken } from '../../lib/api';
import IntegrationDocs from '../../components/IntegrationDocs';

export default function Docs() {
  const [key, setKey] = useState(null);
  useEffect(() => { if (getToken()) api('/auth/me').then((m) => setKey(m.apiKey)).catch(() => {}); }, []);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">AddressFix API docs</h1>
        <p className="text-sm text-stone-600">
          {key ? 'Your API key is already filled into the examples.' : <>Get your API key: <Link href="/signup" className="text-brand underline">sign up for 1 month free</Link> with $50 of test credit.</>}
        </p>
      </div>
      <IntegrationDocs apiKey={key} />
    </div>
  );
}
