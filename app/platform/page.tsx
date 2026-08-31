import { PlatformAdmin } from '@/app/components/PlatformAdmin';
import { requireAppUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function PlatformPage() {
  const user = await requireAppUser('PLATFORM_ADMIN');
  return <PlatformAdmin user={user} />;
}
