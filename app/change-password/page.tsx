import { ChangePasswordForm } from '@/app/components/ChangePasswordForm';
import { requireAppUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function ChangePasswordPage() {
  const user = await requireAppUser();
  return <ChangePasswordForm forced={user.mustChangePassword} userName={user.name} />;
}
