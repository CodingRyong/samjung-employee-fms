import { EmployeeToday } from '@/app/components/EmployeeToday';
import { requireAppUser } from '@/app/lib/session';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const user = await requireAppUser('EMPLOYEE');
  if (user.mustChangePassword) redirect('/change-password');
  return <EmployeeToday initialUser={user} />;
}
