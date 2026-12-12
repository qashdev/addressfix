import './globals.css';
import Link from 'next/link';
import Nav from '../components/Nav';

export const metadata = {
  title: 'AddressFix — ship to the right address, every time',
  description: 'Global address correction API. Pay as you go with Stripe Billing meters and thresholds.',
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
            <Nav />
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
