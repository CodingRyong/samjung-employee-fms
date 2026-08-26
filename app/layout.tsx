import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FmsShell } from './components/FmsShell';
import './globals.css';

export const metadata: Metadata = {
  title: '삼정 통합 운영 FMS',
  description: '삼정 3개 법인의 직원, 업무, 현장, 일정, 근태를 통합 관리하는 내부 운영 플랫폼',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body><Suspense fallback={null}><FmsShell>{children}</FmsShell></Suspense></body>
    </html>
  );
}
