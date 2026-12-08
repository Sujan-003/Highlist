import type { Metadata, Viewport } from 'next';
import './globals.css';
import { HighlistProvider } from '@/context/HighlistContext';
import { AppShell } from '@/components/layout/AppShell';

export const metadata: Metadata = {
  title: 'Highlist — 52-Week High Stock Tracker',
  description:
    'Personal local-first 52-week high stock tracker for Chartink daily snapshots.',
  applicationName: 'Highlist',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Highlist',
  },
};

export const viewport: Viewport = {
  themeColor: '#1A73E8',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        <HighlistProvider>
          <AppShell>{children}</AppShell>
        </HighlistProvider>
      </body>
    </html>
  );
}
