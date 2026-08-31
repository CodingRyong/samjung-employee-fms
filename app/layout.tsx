import type { Metadata, Viewport } from 'next';
import { PwaManager } from '@/app/components/PwaManager';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://samjung-operations-fms.sanjung6114.chatgpt.site'),
  title: '삼정 직원현황',
  applicationName: '삼정 FMS',
  description: '삼정 3개 회사의 출근, 외근, 휴가 상태를 간편하게 확인하는 직원 현황 시스템',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/icons/fms-192.png', sizes: '192x192' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, statusBarStyle: 'default', title: '삼정 FMS' },
  formatDetection: { telephone: false },
  openGraph: {
    title: '삼정 직원현황',
    description: '출근 · 외근 · 휴가를 한눈에',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: '삼정 직원현황' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: '삼정 직원현황',
    description: '출근 · 외근 · 휴가를 한눈에',
    images: ['/og.png'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
  colorScheme: 'light',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}<PwaManager /></body></html>;
}
