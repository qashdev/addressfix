import './globals.css';
import Link from 'next/link';

export const metadata = {
  title: 'AddressFix — ship to the right address, every time',
  description: 'Global address correction API with abuse-proof free trials, billed by Stripe.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <header className="border-b border-stone-200 bg-white">
          <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link href="/" className="text-lg font-semibold tracking-tight">
              Address<span className="text-brand">Fix</span>
            </Link>
            <div className="flex items-center gap-5 text-sm text-stone-600">
              <Link href="/" className="hover:text-stone-900">Home</Link>
              <Link href="/demo" className="hover:text-stone-900">Store demo</Link>
              <Link href="/dashboard" className="hover:text-stone-900">Dashboard</Link>
              <Link href="/admin" className="hover:text-stone-900">TrialShield</Link>
              <Link href="/login" className="hover:text-stone-900">Log in</Link>
              <Link href="/signup" className="font-medium text-brand hover:text-brand-dark">Sign up</Link>
              <Link href="/signup" className="btn">Start 1-month free trial</Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
