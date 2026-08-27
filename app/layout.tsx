import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://samjung-operations-fms.sanjung6114.chatgpt.site'),
  title: '삼정 직원현황',
  description: '삼정 3개 회사의 출근, 외근, 휴가 상태를 간편하게 확인하는 직원 현황 시스템',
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
