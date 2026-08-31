import { requireAppUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await requireAppUser('PLATFORM_ADMIN');
  return children;
}
