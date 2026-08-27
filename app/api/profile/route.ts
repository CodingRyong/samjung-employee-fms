import { NextResponse } from 'next/server';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { employeeDto, ensureDatabase, getD1, getOrCreateEmployee } from '@/db/service';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  const body = await request.json() as { name?: string; role?: string; companyId?: number };
  const name = body.name?.trim().slice(0, 30) ?? '';
  const role = body.role?.trim().slice(0, 40) ?? '';
  const companyId = Number(body.companyId);
  if (!name || !role || ![1, 2, 3].includes(companyId)) return NextResponse.json({ error: '이름, 직책, 소속 법인을 확인해 주세요.' }, { status: 400 });

  await ensureDatabase();
  const employee = await getOrCreateEmployee(user);
  const db = getD1();
  await db.prepare('UPDATE employees SET name = ?, role = ?, company_id = ?, updated_at = ? WHERE id = ?')
    .bind(name, role, companyId, new Date().toISOString(), Number(employee.id)).run();
  const updated = await db.prepare(`SELECT e.*, c.name AS company_name FROM employees e JOIN companies c ON c.id = e.company_id WHERE e.id = ?`)
    .bind(Number(employee.id)).first<Record<string, unknown>>();
  return NextResponse.json({ employee: employeeDto(updated!) });
}
