import { createOrganization } from '@/db/tenant-operations';
import type { AppUser } from '@/db/simple-service';

/**
 * Explicit local/test helper only. It is intentionally not imported by runtime bootstrap,
 * so production can never create test tenants automatically.
 */
export async function seedDevelopmentTenants(platformAdmin: AppUser, initialPassword: string) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development tenant seed is disabled in production.');
  }
  const fixtures = [
    { name: 'TEST_ORGANIZATION_A', slug: 'test-organization-a', companyName: 'TEST Company A1',
      adminName: 'Admin A', adminLoginId: 'tenant_admin_a' },
    { name: 'TEST_ORGANIZATION_B', slug: 'test-organization-b', companyName: 'TEST Company B1',
      adminName: 'Admin B', adminLoginId: 'tenant_admin_b' },
  ];
  for (const fixture of fixtures) {
    try {
      await createOrganization(platformAdmin, {
        ...fixture, timezone: 'Asia/Seoul', adminPassword: initialPassword,
        requestKey: crypto.randomUUID(),
      });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('이미 사용 중')) throw error;
    }
  }
}
