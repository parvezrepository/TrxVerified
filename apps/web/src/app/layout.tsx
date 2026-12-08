import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TRXVERIFIED — Universal Transaction Verification & Reconciliation',
  description:
    'Multi-project payment verification and Google Sheets reconciliation dashboard.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
