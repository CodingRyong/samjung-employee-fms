import { OwnerFrame } from '@/app/components/OwnerFrame';
import { requireAppUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser(['ORG_ADMIN', 'PLATFORM_ADMIN']);
  return <OwnerFrame user={user}>{children}</OwnerFrame>;
}
