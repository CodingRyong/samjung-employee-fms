import { EmployeeDetail } from '@/app/components/EmployeeDetail';

export default async function EmployeeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const tab = query.tab === 'work' || query.tab === 'leave' || query.tab === 'correction' ? query.tab : 'basic';
  return <EmployeeDetail employeeId={Number(id)} tab={tab} />;
}
