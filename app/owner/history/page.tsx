import { WorkRecords } from '@/app/components/WorkRecords';
import { requireAppUser } from '@/app/lib/session';

export default async function OwnerHistoryPage() {
  const user = await requireAppUser(['ORG_ADMIN', 'PLATFORM_ADMIN']);
  return <WorkRecords canExport={user.role === 'ORG_ADMIN'} />;
}
