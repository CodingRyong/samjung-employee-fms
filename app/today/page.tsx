import { EmployeeToday } from '@/app/components/EmployeeToday';
import { requireAppUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const user = await requireAppUser('EMPLOYEE');
  return <EmployeeToday initialUser={user} />;
}
