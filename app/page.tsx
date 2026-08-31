import { redirect } from 'next/navigation';
import { LoginForm } from './components/LoginForm';
import { getCurrentAppUser, homeForRole } from './lib/session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await getCurrentAppUser();
  if (user) redirect(user.mustChangePassword ? '/change-password' : homeForRole(user.role));
  return <LoginForm />;
}
