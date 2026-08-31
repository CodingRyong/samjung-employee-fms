import {
  EVENT_LABELS,
  STATUS_LABELS,
  employeeTransitionError,
  eventForAdminStatus,
  statusAfterEvent,
  workStatusFromEvent,
  type EmployeeAction,
  type OwnerStatusCode,
  type StatusEventSource,
  type StatusEventType,
  type WorkStatusCode,
} from '@/app/lib/fms-domain';
import {
  ensureSimpleDatabase,
  getSimpleD1,
  koreanDate,
  koreanDateLabel,
  koreanTime,
  type AppUser,
} from '@/db/simple-service';

type EventRow = {
  id: number;
  event_type: StatusEventType;
  occurred_at: string;
  source: StatusEventSource;
  note: string;
  site_name: string | null;
  expected_end_time: string | null;
  actor_name: string;
};

type LeaveRow = {
  id: number;
  created_at: string;
  updated_at: string;
  source: StatusEventSource;
  memo: string;
  actor_name: string;
};

type StatusContext = {
  eventRows: EventRow[];
  lastEvent: EventRow | null;
  leave: LeaveRow | null;
  workStatus: WorkStatusCode;
  displayStatus: OwnerStatusCode;
};

export class OperationError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = 'OperationError';
  }
}

export function operationErrorResponse(error: unknown) {
  if (error instanceof OperationError) return { status: error.status, error: error.message };
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('EMPLOYEE_ON_LEAVE')) return { status: 409, error: '휴가일에는 근무 상태를 변경할 수 없습니다.' };
  if (message.includes('LEAVE_AFTER_STATUS_EVENT')) return { status: 409, error: '근무 기록이 시작된 날에는 휴가를 등록할 수 없습니다.' };
  if (message.includes('INVALID_STATUS_TRANSITION')) return { status: 409, error: '상태가 이미 변경되었습니다. 화면을 새로고침한 뒤 다시 시도해 주세요.' };
  if (message.includes('STALE_ADMIN_CORRECTION')) {
    return { status: 409, error: '직원 상태가 방금 변경되었습니다. 최신 상태를 확인한 뒤 다시 수정해 주세요.' };
  }
  if (message.includes('STALE_LEAVE_CORRECTION')) {
    return { status: 409, error: '휴가 또는 근무 상태가 방금 변경되었습니다. 최신 상태를 확인한 뒤 다시 수정해 주세요.' };
  }
  if (message.includes('IDENTITY_MISMATCH') || message.includes('TARGET_MISMATCH')) {
    return { status: 409, error: '직원 또는 회사 정보를 확인할 수 없습니다.' };
  }
  if (message.includes('_IMMUTABLE')) return { status: 409, error: '이미 기록된 원본은 변경할 수 없습니다.' };
  if (message.includes('AUDIT_REQUEST_KEY_CONFLICT')) return { status: 409, error: '요청 식별자가 이미 사용되었습니다.' };
  if (message.includes('UNIQUE constraint failed')) return { status: 409, error: '같은 요청이 이미 처리되었습니다.' };
  console.error('FMS operation failed', error);
  return { status: 500, error: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
}

async function readStatusContext(
  db: D1Database,
  organizationId: number,
  employeeId: number,
  statusDate: string,
): Promise<StatusContext> {
  const [events, leave] = await Promise.all([
    db.prepare(`SELECT e.id, e.event_type, e.occurred_at, e.source, e.note,
      e.site_name, e.expected_end_time, actor.name AS actor_name
      FROM employee_status_events e
      JOIN fms_users actor ON actor.id = e.performed_by_user_id
        AND (actor.organization_id = e.organization_id OR actor.role = 'PLATFORM_ADMIN')
      WHERE e.organization_id = ? AND e.employee_id = ? AND e.status_date = ?
      ORDER BY e.occurred_at ASC, e.id ASC`)
      .bind(organizationId, employeeId, statusDate).all<EventRow>(),
    db.prepare(`SELECT l.id, l.created_at, l.updated_at, l.source, l.memo,
      actor.name AS actor_name
      FROM employee_leaves l
      JOIN fms_users actor ON actor.id = COALESCE(l.updated_by_user_id, l.created_by_user_id)
        AND (actor.organization_id = l.organization_id OR actor.role = 'PLATFORM_ADMIN')
      WHERE l.organization_id = ? AND l.employee_id = ? AND l.leave_date = ? AND l.leave_type = 'FULL_DAY'
        AND l.cancelled_at IS NULL
      ORDER BY l.id DESC LIMIT 1`).bind(organizationId, employeeId, statusDate).first<LeaveRow>(),
  ]);
  const eventRows = events.results;
  const lastEvent = eventRows.at(-1) ?? null;
  const workStatus = workStatusFromEvent(lastEvent?.event_type);
  return {
    eventRows,
    lastEvent,
    leave: leave ?? null,
    workStatus,
    displayStatus: leave ? 'LEAVE' : workStatus,
  };
}

function currentOutsideDetails(context: StatusContext) {
  if (context.displayStatus !== 'OUTSIDE' || !context.lastEvent) {
    return { siteName: null, expectedEndTime: null };
  }
  return {
    siteName: context.lastEvent.site_name,
    expectedEndTime: context.lastEvent.expected_end_time,
  };
}

function serializeToday(user: AppUser, statusDate: string, context: StatusContext) {
  const outside = currentOutsideDetails(context);
  const updatedAt = context.leave?.updated_at ?? context.lastEvent?.occurred_at ?? null;
  const currentTime = koreanTime();
  const labelDate = new Date(`${statusDate}T12:00:00+09:00`);
  return {
    user,
    date: statusDate,
    dateLabel: koreanDateLabel(labelDate),
    status: {
      code: context.displayStatus,
      label: STATUS_LABELS[context.displayStatus],
      siteName: outside.siteName,
      expectedEndTime: outside.expectedEndTime,
      updatedAt,
      updatedTime: updatedAt ? koreanTime(new Date(updatedAt)) : null,
      overdue: context.displayStatus === 'OUTSIDE' && Boolean(outside.expectedEndTime)
        && currentTime > String(outside.expectedEndTime),
    },
    timeline: context.eventRows.map((event) => ({
      id: event.id,
      eventType: event.event_type,
      label: EVENT_LABELS[event.event_type],
      time: koreanTime(new Date(event.occurred_at)),
      occurredAt: event.occurred_at,
      source: event.source,
      actorName: event.actor_name,
      note: event.note,
      siteName: event.site_name,
      expectedEndTime: event.expected_end_time,
    })),
  };
}

export async function getEmployeeToday(user: AppUser, statusDate = koreanDate()) {
  await ensureSimpleDatabase();
  const context = await readStatusContext(getSimpleD1(), user.organizationId, user.id, statusDate);
  return serializeToday(user, statusDate, context);
}

type EmployeeActionInput = {
  action: EmployeeAction;
  siteName?: string;
  expectedEndTime?: string;
  requestKey: string;
};

function outsideInput(input: EmployeeActionInput) {
  if (input.action !== 'OUTSIDE_START') return { siteName: null, expectedEndTime: null };
  const siteName = input.siteName?.trim().slice(0, 80) ?? '';
  const expectedEndTime = input.expectedEndTime?.trim() ?? '';
  if (!siteName || !/^([01]\d|2[0-3]):[0-5]\d$/.test(expectedEndTime)) {
    throw new OperationError('외근 현장명과 예상 종료시간을 확인해 주세요.');
  }
  return { siteName, expectedEndTime };
}

async function employeeRequestAlreadyHandled(
  db: D1Database,
  organizationId: number,
  userId: number,
  input: EmployeeActionInput,
) {
  const event = await db.prepare(`SELECT employee_id, event_type FROM employee_status_events
    WHERE organization_id = ? AND request_key = ?`)
    .bind(organizationId, input.requestKey).first<{ employee_id: number; event_type: string }>();
  if (event) {
    if (Number(event.employee_id) === userId && event.event_type === input.action) return true;
    throw new OperationError('요청 식별자가 이미 사용되었습니다.', 409);
  }
  const leave = await db.prepare(`SELECT employee_id FROM employee_leaves
    WHERE organization_id = ? AND request_key = ?`)
    .bind(organizationId, input.requestKey).first<{ employee_id: number }>();
  if (!leave) return false;
  if (Number(leave.employee_id) === userId && input.action === 'LEAVE_FULL_DAY') return true;
  throw new OperationError('요청 식별자가 이미 사용되었습니다.', 409);
}

export async function applyEmployeeAction(user: AppUser, input: EmployeeActionInput) {
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const eventTime = new Date();
  const statusDate = koreanDate(eventTime);
  const now = eventTime.toISOString();
  if (await employeeRequestAlreadyHandled(db, user.organizationId, user.id, input)) return getEmployeeToday(user, statusDate);

  const context = await readStatusContext(db, user.organizationId, user.id, statusDate);

  if (input.action === 'LEAVE_FULL_DAY') {
    if (context.displayStatus === 'LEAVE') throw new OperationError('오늘 휴가가 이미 등록되어 있습니다.', 409);
    if (context.workStatus !== 'UNREGISTERED') {
      throw new OperationError('근무 기록이 시작된 날에는 휴가를 등록할 수 없습니다.', 409);
    }
    try {
      await db.batch([
        db.prepare(`INSERT INTO employee_leaves
          (organization_id, company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
            created_at, updated_by_user_id, updated_at, memo, request_key)
          VALUES (?, ?, ?, ?, 'FULL_DAY', 'EMPLOYEE', ?, ?, ?, ?, '', ?)`)
          .bind(user.organizationId, user.companyId, user.id, statusDate,
            user.id, now, user.id, now, input.requestKey),
        db.prepare(`INSERT INTO daily_statuses
          (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
          VALUES (?, ?, ?, 'LEAVE', NULL, NULL, ?)
          ON CONFLICT(user_id, status_date) DO UPDATE SET status = 'LEAVE', site_name = NULL,
            expected_end_time = NULL, updated_at = excluded.updated_at,
            organization_id = excluded.organization_id`)
          .bind(user.organizationId, user.id, statusDate, now),
      ]);
    } catch (error) {
      if (await employeeRequestAlreadyHandled(db, user.organizationId, user.id, input)) return getEmployeeToday(user, statusDate);
      throw error;
    }
    return getEmployeeToday(user, statusDate);
  }

  const transitionIssue = employeeTransitionError(context.workStatus, input.action, Boolean(context.leave));
  if (transitionIssue) throw new OperationError(transitionIssue, 409);
  const outside = outsideInput(input);
  const nextStatus = statusAfterEvent(input.action);
  try {
    await db.batch([
      db.prepare(`INSERT INTO employee_status_events
        (organization_id, company_id, employee_id, event_type, status_date, occurred_at, created_at,
          performed_by_user_id, source, note, site_name, expected_end_time, request_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'EMPLOYEE', '', ?, ?, ?)`)
        .bind(user.organizationId, user.companyId, user.id, input.action, statusDate, now, now, user.id,
          outside.siteName, outside.expectedEndTime, input.requestKey),
      db.prepare(`INSERT INTO daily_statuses
        (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, status_date) DO UPDATE SET status = excluded.status,
          site_name = excluded.site_name, expected_end_time = excluded.expected_end_time,
          updated_at = excluded.updated_at, organization_id = excluded.organization_id`)
        .bind(user.organizationId, user.id, statusDate, nextStatus, outside.siteName, outside.expectedEndTime, now),
    ]);
  } catch (error) {
    if (await employeeRequestAlreadyHandled(db, user.organizationId, user.id, input)) return getEmployeeToday(user, statusDate);
    throw error;
  }
  return getEmployeeToday(user, statusDate);
}

export async function ownerCompanyAccess(owner: AppUser, includeInactive = false) {
  await ensureSimpleDatabase();
  const rows = await getSimpleD1().prepare(`SELECT c.id, c.code, c.name, c.status
    FROM fms_companies c WHERE c.organization_id = ? AND (? = 1 OR c.status = 'ACTIVE')
    ORDER BY c.name, c.id`).bind(owner.organizationId, includeInactive ? 1 : 0).all<Record<string, unknown>>();
  return rows.results.map((row) => ({
    id: Number(row.id), code: String(row.code), name: String(row.name), status: String(row.status),
  }));
}

export async function assertOwnerCompanyAccess(owner: AppUser, companyId: number, includeInactive = false) {
  await ensureSimpleDatabase();
  const access = await getSimpleD1().prepare(`SELECT 1 AS allowed FROM fms_companies
    WHERE id = ? AND organization_id = ? AND (? = 1 OR status = 'ACTIVE')`)
    .bind(companyId, owner.organizationId, includeInactive ? 1 : 0).first();
  if (!access) throw new OperationError('해당 회사에 대한 관리 권한이 없습니다.', 403);
}

type DashboardEmployeeRow = {
  id: number;
  name: string;
  login_id: string;
  company_id: number;
  company_name: string;
};

type DashboardEventRow = EventRow & { employee_id: number };
type DashboardLeaveRow = LeaveRow & { employee_id: number };

export async function listOwnerDashboard(owner: AppUser, statusDate = koreanDate()) {
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const [employees, events, leaves, companies] = await Promise.all([
    db.prepare(`SELECT u.id, u.name, u.login_id, u.company_id, c.name AS company_name
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE u.organization_id = ? AND u.role = 'EMPLOYEE' AND u.is_active = 1
        AND u.deleted_at IS NULL AND c.status = 'ACTIVE'
      ORDER BY c.name, u.name`).bind(owner.organizationId).all<DashboardEmployeeRow>(),
    db.prepare(`SELECT e.employee_id, e.id, e.event_type, e.occurred_at, e.source, e.note,
      e.site_name, e.expected_end_time, actor.name AS actor_name
      FROM employee_status_events e
      JOIN fms_users actor ON actor.id = e.performed_by_user_id
        AND (actor.organization_id = e.organization_id OR actor.role = 'PLATFORM_ADMIN')
      WHERE e.organization_id = ? AND e.status_date = ?
      ORDER BY e.employee_id, e.occurred_at ASC, e.id ASC`)
      .bind(owner.organizationId, statusDate).all<DashboardEventRow>(),
    db.prepare(`SELECT l.employee_id, l.id, l.created_at, l.updated_at, l.source, l.memo,
      actor.name AS actor_name
      FROM employee_leaves l
      JOIN fms_users actor ON actor.id = COALESCE(l.updated_by_user_id, l.created_by_user_id)
        AND (actor.organization_id = l.organization_id OR actor.role = 'PLATFORM_ADMIN')
      WHERE l.organization_id = ? AND l.leave_date = ? AND l.leave_type = 'FULL_DAY'
        AND l.cancelled_at IS NULL`)
      .bind(owner.organizationId, statusDate).all<DashboardLeaveRow>(),
    ownerCompanyAccess(owner),
  ]);

  const latestEvents = new Map<number, DashboardEventRow>();
  for (const event of events.results) latestEvents.set(Number(event.employee_id), event);
  const leaveByEmployee = new Map(leaves.results.map((leave) => [Number(leave.employee_id), leave]));
  const currentTime = koreanTime();
  return {
    date: statusDate,
    dateLabel: koreanDateLabel(),
    serverTime: currentTime,
    refreshedAt: currentTime,
    organization: {
      id: owner.organizationId,
      name: owner.organizationName,
      slug: owner.organizationSlug,
      timezone: owner.organizationTimezone,
    },
    companies,
    employees: employees.results.map((employee) => {
      const event = latestEvents.get(Number(employee.id)) ?? null;
      const leave = leaveByEmployee.get(Number(employee.id)) ?? null;
      const workStatus = workStatusFromEvent(event?.event_type);
      const status: OwnerStatusCode = leave ? 'LEAVE' : workStatus;
      return {
        id: Number(employee.id),
        name: employee.name,
        loginId: employee.login_id,
        companyId: Number(employee.company_id),
        companyName: employee.company_name,
        status,
        siteName: status === 'OUTSIDE' ? event?.site_name ?? null : null,
        expectedEndTime: status === 'OUTSIDE' ? event?.expected_end_time ?? null : null,
        updatedAt: leave?.updated_at ?? event?.occurred_at ?? null,
        updatedTime: leave?.updated_at ? koreanTime(new Date(leave.updated_at))
          : event?.occurred_at ? koreanTime(new Date(event.occurred_at)) : null,
        overdue: status === 'OUTSIDE' && Boolean(event?.expected_end_time)
          && currentTime > String(event?.expected_end_time),
        lastSource: leave?.source ?? event?.source ?? null,
        lastActorName: leave?.actor_name ?? event?.actor_name ?? null,
        lastNote: leave?.memo ?? event?.note ?? '',
      };
    }),
  };
}

type AdminStatusInput = {
  employeeId: number;
  status: OwnerStatusCode;
  siteName?: string;
  expectedEndTime?: string;
  reason: string;
  requestKey: string;
};

export type AuditInput = {
  organizationId: number;
  companyId: number | null;
  actorUserId: number;
  targetType: string;
  targetId: number;
  action: string;
  requestKey: string;
  before: unknown;
  after: unknown;
  reason: string;
  createdAt: string;
};

export function auditStatement(db: D1Database, input: AuditInput) {
  return db.prepare(`INSERT INTO fms_audit_logs
    (organization_id, company_id, actor_user_id, target_type, target_id, action, request_key,
      before_json, after_json, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(input.organizationId, input.companyId, input.actorUserId, input.targetType, input.targetId, input.action,
      input.requestKey, JSON.stringify(input.before ?? null), JSON.stringify(input.after ?? null),
      input.reason, input.createdAt);
}

async function adminRequestAlreadyHandled(
  db: D1Database,
  organizationId: number,
  ownerId: number,
  employeeId: number,
  status: OwnerStatusCode,
  requestKey: string,
) {
  const auditKey = status === 'LEAVE' ? `${requestKey}_audit_leave` : `${requestKey}_audit_status`;
  const row = await db.prepare(`SELECT id, target_id, after_json FROM fms_audit_logs
    WHERE organization_id = ? AND actor_user_id = ? AND request_key = ? LIMIT 1`)
    .bind(organizationId, ownerId, auditKey).first<{ id: number; target_id: number; after_json: string }>();
  if (!row) return false;
  let recordedStatus: unknown;
  try {
    recordedStatus = (JSON.parse(row.after_json) as { status?: unknown }).status;
  } catch {
    throw new OperationError('요청 식별자의 감사 기록을 확인할 수 없습니다.', 409);
  }
  if (Number(row.target_id) !== employeeId || recordedStatus !== status) {
    throw new OperationError('요청 식별자가 이미 사용되었습니다.', 409);
  }
  return true;
}

export async function correctEmployeeStatus(owner: AppUser, input: AdminStatusInput) {
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const target = await db.prepare(`SELECT u.id, u.name, u.company_id, c.name AS company_name
    FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
      AND c.organization_id = u.organization_id
    WHERE u.organization_id = ? AND u.id = ? AND u.role = 'EMPLOYEE'
      AND u.deleted_at IS NULL`)
    .bind(owner.organizationId, input.employeeId).first<Record<string, unknown>>();
  if (!target) throw new OperationError('직원을 찾지 못했거나 관리 권한이 없습니다.', 404);
  if (await adminRequestAlreadyHandled(
    db, owner.organizationId, owner.id, input.employeeId, input.status, input.requestKey,
  )) {
    const dashboard = await listOwnerDashboard(owner);
    return dashboard.employees.find((employee) => employee.id === input.employeeId) ?? null;
  }

  const correctionTime = new Date();
  const statusDate = koreanDate(correctionTime);
  const context = await readStatusContext(db, owner.organizationId, input.employeeId, statusDate);
  const now = correctionTime.toISOString();
  const outside = input.status === 'OUTSIDE'
    ? outsideInput({ action: 'OUTSIDE_START', siteName: input.siteName,
      expectedEndTime: input.expectedEndTime, requestKey: input.requestKey })
    : { siteName: null, expectedEndTime: null };
  const before = {
    status: context.displayStatus,
    statusDate,
    eventId: context.lastEvent?.id ?? null,
    leaveId: context.leave?.id ?? null,
    leaveMemo: context.leave?.memo ?? null,
    leaveSource: context.leave?.source ?? null,
    leaveUpdatedAt: context.leave?.updated_at ?? null,
    ...currentOutsideDetails(context),
  };
  const after = {
    status: input.status,
    statusDate,
    leaveMemo: input.status === 'LEAVE' ? input.reason : null,
    ...outside,
  };
  const statements: D1PreparedStatement[] = [];

  if (input.status === 'LEAVE') {
    statements.push(auditStatement(db, {
      organizationId: owner.organizationId, companyId: Number(target.company_id),
      actorUserId: owner.id, targetType: 'EMPLOYEE_LEAVE',
      targetId: input.employeeId, action: context.leave ? 'LEAVE_UPDATE' : 'LEAVE_REGISTER',
      requestKey: `${input.requestKey}_audit_leave`, before, after, reason: input.reason, createdAt: now,
    }));
    if (context.leave) {
      statements.push(db.prepare(`UPDATE employee_leaves SET updated_by_user_id = ?, updated_at = ?, memo = ?
        WHERE organization_id = ? AND id = ? AND cancelled_at IS NULL`)
        .bind(owner.id, now, input.reason, owner.organizationId, context.leave.id));
    } else {
      statements.push(db.prepare(`INSERT INTO employee_leaves
        (organization_id, company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
          created_at, updated_by_user_id, updated_at, memo, request_key)
        VALUES (?, ?, ?, ?, 'FULL_DAY', 'ADMIN', ?, ?, ?, ?, ?, ?)`)
        .bind(owner.organizationId, Number(target.company_id), input.employeeId, statusDate, owner.id, now,
          owner.id, now, input.reason, `${input.requestKey}_leave`));
    }
    statements.push(db.prepare(`INSERT INTO daily_statuses
      (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, 'LEAVE', NULL, NULL, ?)
      ON CONFLICT(user_id, status_date) DO UPDATE SET status = 'LEAVE', site_name = NULL,
        expected_end_time = NULL, updated_at = excluded.updated_at,
        organization_id = excluded.organization_id`)
      .bind(owner.organizationId, input.employeeId, statusDate, now));
  } else {
    if (context.leave) {
      statements.push(auditStatement(db, {
        organizationId: owner.organizationId, companyId: Number(target.company_id),
        actorUserId: owner.id, targetType: 'EMPLOYEE_LEAVE',
        targetId: input.employeeId, action: 'LEAVE_CANCEL',
        requestKey: `${input.requestKey}_audit_leave_cancel`, before,
        after: { leaveCancelled: true, statusDate, leaveId: context.leave.id,
          previousMemo: context.leave.memo, cancelledAt: now },
        reason: input.reason, createdAt: now,
      }));
      statements.push(db.prepare(`UPDATE employee_leaves SET cancelled_at = ?, cancellation_reason = ?,
        cancelled_by_user_id = ?, updated_by_user_id = ?, updated_at = ?
        WHERE organization_id = ? AND id = ? AND cancelled_at IS NULL`)
        .bind(now, input.reason, owner.id, owner.id, now, owner.organizationId, context.leave.id));
    }
    const eventType = eventForAdminStatus(input.status);
    statements.push(db.prepare(`INSERT INTO employee_status_events
      (organization_id, company_id, employee_id, event_type, status_date, occurred_at, created_at,
        performed_by_user_id, source, note, site_name, expected_end_time,
        correction_of_event_id, request_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ADMIN', ?, ?, ?, ?, ?)`)
      .bind(owner.organizationId, Number(target.company_id), input.employeeId,
        eventType, statusDate, now, now,
        owner.id, input.reason, outside.siteName, outside.expectedEndTime,
        context.lastEvent?.id ?? null, `${input.requestKey}_event`));
    statements.push(db.prepare(`INSERT INTO daily_statuses
      (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, status_date) DO UPDATE SET status = excluded.status,
        site_name = excluded.site_name, expected_end_time = excluded.expected_end_time,
        updated_at = excluded.updated_at, organization_id = excluded.organization_id`)
      .bind(owner.organizationId, input.employeeId, statusDate,
        input.status, outside.siteName, outside.expectedEndTime, now));
    statements.push(auditStatement(db, {
      organizationId: owner.organizationId, companyId: Number(target.company_id),
      actorUserId: owner.id, targetType: 'EMPLOYEE_STATUS',
      targetId: input.employeeId, action: 'EMPLOYEE_STATUS_CORRECT',
      requestKey: `${input.requestKey}_audit_status`, before, after, reason: input.reason, createdAt: now,
    }));
  }

  try {
    await db.batch(statements);
  } catch (error) {
    if (!(await adminRequestAlreadyHandled(
      db, owner.organizationId, owner.id, input.employeeId, input.status, input.requestKey,
    ))) throw error;
  }
  const dashboard = await listOwnerDashboard(owner, statusDate);
  return dashboard.employees.find((employee) => employee.id === input.employeeId) ?? null;
}

const HISTORY_EVENT_TYPES = [
  'CLOCK_IN', 'OUTSIDE_START', 'OUTSIDE_END', 'CLOCK_OUT', 'STATUS_RESET', 'LEAVE_SET', 'LEAVE_CANCEL',
] as const;

export type OwnerHistoryFilters = {
  date?: string;
  employee?: string;
  companyId?: number;
  eventType?: string;
};

export async function listOwnerHistory(owner: AppUser, filters: OwnerHistoryFilters = {}) {
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const conditions = ['h.organization_id = ?'];
  const params: unknown[] = [owner.organizationId];
  if (filters.date && /^\d{4}-\d{2}-\d{2}$/.test(filters.date)) {
    conditions.push('h.status_date = ?');
    params.push(filters.date);
  }
  const employee = filters.employee?.trim().slice(0, 50);
  if (employee) {
    conditions.push('target.name LIKE ?');
    params.push(`%${employee}%`);
  }
  if (Number.isInteger(filters.companyId)) {
    conditions.push(`h.company_id = ? AND EXISTS (
      SELECT 1 FROM fms_companies scoped_company
      WHERE scoped_company.id = h.company_id AND scoped_company.organization_id = ?
    )`);
    params.push(filters.companyId);
    params.push(owner.organizationId);
  }
  if (filters.eventType && (HISTORY_EVENT_TYPES as readonly string[]).includes(filters.eventType)) {
    conditions.push('h.event_type = ?');
    params.push(filters.eventType);
  }
  const rows = await db.prepare(`WITH history_items AS (
      SELECT 'event-' || e.id AS item_key, e.organization_id, e.company_id, e.employee_id, e.status_date,
        e.event_type, e.occurred_at, e.source, e.note, e.site_name, e.expected_end_time,
        e.performed_by_user_id AS actor_user_id
      FROM employee_status_events e WHERE e.organization_id = ?
      UNION ALL
      SELECT 'leave-set-' || l.id, l.organization_id, l.company_id, l.employee_id, l.leave_date,
        'LEAVE_SET', l.created_at, l.source, l.memo, NULL, NULL, l.created_by_user_id
      FROM employee_leaves l WHERE l.organization_id = ?
      UNION ALL
      SELECT 'leave-cancel-' || l.id, l.organization_id, l.company_id, l.employee_id, l.leave_date,
        'LEAVE_CANCEL', l.updated_at, 'ADMIN', COALESCE(l.cancellation_reason, ''), NULL, NULL,
        COALESCE(l.updated_by_user_id, l.created_by_user_id)
      FROM employee_leaves l WHERE l.organization_id = ? AND l.cancelled_at IS NOT NULL
    )
    SELECT h.*, target.name AS employee_name, company.name AS company_name, actor.name AS actor_name
    FROM history_items h
    JOIN fms_users target ON target.id = h.employee_id AND target.organization_id = h.organization_id
    JOIN fms_companies company ON company.id = h.company_id AND company.organization_id = h.organization_id
    JOIN fms_users actor ON actor.id = h.actor_user_id
      AND (actor.organization_id = h.organization_id OR actor.role = 'PLATFORM_ADMIN')
    WHERE ${conditions.join(' AND ')}
    ORDER BY h.occurred_at DESC, h.item_key DESC LIMIT 300`)
    .bind(owner.organizationId, owner.organizationId, owner.organizationId, ...params)
    .all<Record<string, unknown>>();

  return {
    companies: await ownerCompanyAccess(owner),
    items: rows.results.map((row) => {
      const eventType = String(row.event_type);
      const resultStatus = eventType === 'LEAVE_SET' ? 'LEAVE'
        : eventType === 'LEAVE_CANCEL' ? null
          : statusAfterEvent(eventType as StatusEventType);
      return {
        key: String(row.item_key),
        statusDate: String(row.status_date),
        employeeName: String(row.employee_name),
        companyId: Number(row.company_id),
        companyName: String(row.company_name),
        eventType,
        eventLabel: eventType === 'LEAVE_SET' ? '휴가 등록'
          : eventType === 'LEAVE_CANCEL' ? '휴가 취소'
            : EVENT_LABELS[eventType as StatusEventType],
        resultStatus,
        occurredAt: String(row.occurred_at),
        time: koreanTime(new Date(String(row.occurred_at))),
        actorName: String(row.actor_name),
        source: String(row.source),
        note: String(row.note ?? ''),
        siteName: row.site_name ? String(row.site_name) : null,
        expectedEndTime: row.expected_end_time ? String(row.expected_end_time) : null,
        isAdminCorrection: String(row.source) === 'ADMIN',
      };
    }),
  };
}
