import {
  RECORD_HEALTH_LABELS,
  REVIEW_HEALTH_CODES,
  isIsoDate,
  isYearMonth,
  koreanLocalDateTimeToIso,
  monthDateRange,
  summarizeAttendanceDay,
  type AttendanceEvent,
  type AttendanceLeave,
  type DailyAttendanceSummary,
  type RecordHealth,
} from '@/app/lib/attendance-summary';
import {
  EVENT_LABELS,
  STATUS_LABELS,
  eventForAdminStatus,
  type OwnerStatusCode,
  type StatusEventType,
} from '@/app/lib/fms-domain';
import { auditStatement, assertOwnerCompanyAccess, OperationError, ownerCompanyAccess } from '@/db/fms-operations';
import { ensureSimpleDatabase, getSimpleD1, koreanDate, koreanTime, type AppUser } from '@/db/simple-service';

type EmployeeRow = {
  id: number;
  name: string;
  login_id: string;
  company_id: number;
  company_name: string;
  is_active: number;
  must_change_password: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type WorkCandidateRow = EmployeeRow & { status_date: string };

type EventRow = {
  id: number;
  organization_id: number;
  company_id: number;
  company_name: string;
  employee_id: number;
  event_type: StatusEventType;
  status_date: string;
  occurred_at: string;
  created_at: string;
  source: 'EMPLOYEE' | 'ADMIN' | 'MIGRATION';
  note: string;
  site_name: string | null;
  expected_end_time: string | null;
  correction_of_event_id: number | null;
  basis_event_id: number | null;
  admin_operation: 'EVENT_ADD' | 'TIME_CORRECTION' | 'STATUS_CORRECTION' | null;
  actor_name: string;
};

type LeaveRow = {
  id: number;
  organization_id: number;
  company_id: number;
  company_name: string;
  employee_id: number;
  leave_date: string;
  leave_type: 'FULL_DAY' | 'AM_HALF' | 'PM_HALF';
  source: 'EMPLOYEE' | 'ADMIN' | 'MIGRATION';
  created_at: string;
  updated_at: string;
  memo: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  actor_name: string;
  cancelled_by_name: string | null;
};

export type WorkRecordFilters = {
  view?: 'daily' | 'monthly';
  date?: string;
  month?: string;
  from?: string;
  to?: string;
  companyId?: number;
  employee?: string;
  employeeId?: number;
  health?: RecordHealth;
  eventType?: StatusEventType;
  status?: OwnerStatusCode;
  reviewOnly?: boolean;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
};

function pageValue(value: number | undefined) {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1;
}

function pageSizeValue(value: number | undefined) {
  // D1은 쿼리당 100개 바인드가 한계다. 휴가 페이지의 employee/date 쌍(2N)+조직 값이 이를 넘지 않게 한다.
  return Number.isInteger(value) ? Math.min(49, Math.max(20, Number(value))) : 30;
}

function key(employeeId: number, statusDate: string) {
  return `${employeeId}:${statusDate}`;
}

function mapEvent(row: EventRow): AttendanceEvent {
  return {
    id: Number(row.id),
    eventType: row.event_type,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    source: row.source,
    note: row.note,
    siteName: row.site_name,
    expectedEndTime: row.expected_end_time,
    correctionOfEventId: row.correction_of_event_id == null ? null : Number(row.correction_of_event_id),
    basisEventId: row.basis_event_id == null ? null : Number(row.basis_event_id),
    adminOperation: row.admin_operation,
    actorName: row.actor_name,
  };
}

function mapLeave(row: LeaveRow): AttendanceLeave {
  return {
    id: Number(row.id),
    leaveType: row.leave_type,
    memo: row.memo,
    source: row.source,
    updatedAt: row.updated_at,
    actorName: row.actor_name,
  };
}

function timeOrNull(value: AttendanceEvent | null) {
  return value ? koreanTime(new Date(value.occurredAt)) : null;
}

function workRecordDto(
  employee: EmployeeRow,
  statusDate: string,
  eventRows: EventRow[],
  leaveRow: LeaveRow | null,
  today: string,
) {
  const summary = summarizeAttendanceDay({
    statusDate,
    today,
    events: eventRows.map(mapEvent),
    leave: leaveRow ? mapLeave(leaveRow) : null,
  });
  const companyEventIds = (summary.factualEvents.length > 0
    ? summary.factualEvents : summary.effectiveEvents).map((event) => event.id);
  const companyEntries = eventRows
    .filter((event) => companyEventIds.includes(Number(event.id)))
    .map((event) => ({ id: Number(event.company_id), name: event.company_name }));
  if (leaveRow) companyEntries.push({ id: Number(leaveRow.company_id), name: leaveRow.company_name });
  if (companyEntries.length === 0) companyEntries.push({ id: Number(employee.company_id), name: employee.company_name });
  const companies = companyEntries.filter((company, index, entries) => entries
    .findIndex((candidate) => candidate.id === company.id) === index);
  const companyId = companies[0].id;
  const companyName = companies.map((company) => company.name).join(' → ');
  const effectiveIds = new Set(summary.effectiveEvents.map((event) => event.id));
  const factualIds = new Set(summary.factualEvents.map((event) => event.id));
  const timeline = eventRows.map((row) => {
    const event = mapEvent(row);
    return {
      id: event.id,
      eventType: event.eventType,
      label: EVENT_LABELS[event.eventType],
      occurredAt: event.occurredAt,
      time: koreanTime(new Date(event.occurredAt)),
      companyId: Number(row.company_id),
      companyName: row.company_name,
      source: event.source,
      actorName: event.actorName ?? '',
      note: event.note,
      siteName: event.siteName,
      expectedEndTime: event.expectedEndTime,
      corrected: event.source === 'ADMIN',
      effective: effectiveIds.has(event.id),
      correctable: factualIds.has(event.id) && event.eventType !== 'STATUS_RESET',
    };
  });
  const outside = summary.factualEvents
    .filter((event) => event.eventType === 'OUTSIDE_START')
    .map((event) => ({
      id: event.id,
      time: koreanTime(new Date(event.occurredAt)),
      siteName: event.siteName,
      expectedEndTime: event.expectedEndTime,
    }));
  return {
    statusDate,
    employeeId: Number(employee.id),
    employeeName: employee.name,
    companyId,
    companyIds: companies.map((company) => company.id),
    companyName,
    firstClockIn: timeOrNull(summary.firstClockIn),
    firstClockInAt: summary.firstClockIn?.occurredAt ?? null,
    lastClockOut: timeOrNull(summary.lastClockOut),
    lastClockOutAt: summary.lastClockOut?.occurredAt ?? null,
    outsideCount: summary.outsideCount,
    outside,
    lastEvent: summary.lastEvent ? {
      eventType: summary.lastEvent.eventType,
      label: EVENT_LABELS[summary.lastEvent.eventType],
      time: koreanTime(new Date(summary.lastEvent.occurredAt)),
    } : null,
    status: summary.displayStatus,
    statusLabel: STATUS_LABELS[summary.displayStatus],
    leave: summary.leave ? { type: summary.leave.leaveType, memo: summary.leave.memo } : null,
    recordHealth: summary.recordHealth,
    recordHealthLabel: RECORD_HEALTH_LABELS[summary.recordHealth],
    corrected: summary.corrected,
    timeline,
  };
}

function validRange(from: string, to: string) {
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) throw new OperationError('조회 기간을 확인해 주세요.');
  const days = (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000;
  if (days > 366) throw new OperationError('조회 기간은 최대 1년까지 선택할 수 있습니다.');
}

export async function listOwnerWorkRecords(owner: AppUser, filters: WorkRecordFilters = {}) {
  await ensureSimpleDatabase();
  if (filters.month !== undefined && !isYearMonth(filters.month)) throw new OperationError('조회 월을 확인해 주세요.');
  if (filters.date !== undefined && !isIsoDate(filters.date)) throw new OperationError('조회 날짜를 확인해 주세요.');
  if (filters.from !== undefined && !isIsoDate(filters.from)) throw new OperationError('조회 시작일을 확인해 주세요.');
  if (filters.to !== undefined && !isIsoDate(filters.to)) throw new OperationError('조회 종료일을 확인해 주세요.');
  const today = koreanDate();
  const view = filters.view === 'monthly' ? 'monthly' : 'daily';
  const month = isYearMonth(filters.month) ? filters.month : today.slice(0, 7);
  const monthRange = monthDateRange(month);
  const date = isIsoDate(filters.date) ? filters.date : today;
  const from = isIsoDate(filters.from) ? filters.from : view === 'monthly' ? monthRange.from : date;
  const to = isIsoDate(filters.to) ? filters.to : view === 'monthly' ? monthRange.to : date;
  validRange(from, to);
  if (Number.isInteger(filters.companyId)) await assertOwnerCompanyAccess(owner, Number(filters.companyId), true);

  const employeeConditions = ["u.organization_id = ?", "u.role = 'EMPLOYEE'"];
  const employeeParams: unknown[] = [owner.organizationId];
  if (Number.isInteger(filters.employeeId)) {
    employeeConditions.push('u.id = ?');
    employeeParams.push(filters.employeeId);
  }
  const employeeSearch = filters.employee?.trim().slice(0, 50);
  if (employeeSearch) {
    employeeConditions.push('(u.name LIKE ? OR u.login_id LIKE ?)');
    employeeParams.push(`%${employeeSearch}%`, `%${employeeSearch.toLowerCase()}%`);
  }
  if (Number.isInteger(filters.companyId)) {
    employeeConditions.push(`(u.company_id = ? OR EXISTS (
      SELECT 1 FROM employee_status_events company_event
      WHERE company_event.organization_id = u.organization_id AND company_event.employee_id = u.id
        AND company_event.company_id = ? AND company_event.status_date BETWEEN ? AND ?
    ) OR EXISTS (
      SELECT 1 FROM employee_leaves company_leave
      WHERE company_leave.organization_id = u.organization_id AND company_leave.employee_id = u.id
        AND company_leave.company_id = ? AND company_leave.leave_date BETWEEN ? AND ?
        AND company_leave.cancelled_at IS NULL
    ))`);
    employeeParams.push(filters.companyId, filters.companyId, from, to, filters.companyId, from, to);
  }

  const db = getSimpleD1();
  const candidateEmployeeWhere = employeeConditions
    .map((condition) => condition.replaceAll('u.', 'target.')).join(' AND ');
  const volume = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM fms_users target WHERE ${candidateEmployeeWhere}) AS employee_count,
      (SELECT COUNT(*) FROM employee_status_events
        WHERE organization_id = ? AND status_date BETWEEN ? AND ? AND EXISTS (
          SELECT 1 FROM fms_users target WHERE target.id = employee_status_events.employee_id
            AND ${candidateEmployeeWhere}
        )) AS event_count,
      (SELECT COUNT(*) FROM employee_leaves
        WHERE organization_id = ? AND leave_date BETWEEN ? AND ? AND leave_type = 'FULL_DAY'
          AND cancelled_at IS NULL AND EXISTS (
            SELECT 1 FROM fms_users target WHERE target.id = employee_leaves.employee_id
              AND ${candidateEmployeeWhere}
          )) AS leave_count`)
    .bind(...employeeParams, owner.organizationId, from, to, ...employeeParams,
      owner.organizationId, from, to, ...employeeParams)
    .first<{ employee_count: number; event_count: number; leave_count: number }>();
  if (Number(volume?.employee_count ?? 0) > 20_000 || Number(volume?.event_count ?? 0) > 40_000
    || Number(volume?.leave_count ?? 0) > 10_000) {
    throw new OperationError('조회 결과가 너무 많습니다. 날짜 범위나 회사를 좁혀 주세요.', 413);
  }
  const page = pageValue(filters.page);
  const pageSize = pageSizeValue(filters.pageSize);
  const candidateBaseSql = view === 'daily'
    ? `SELECT u.id, u.name, u.login_id, u.company_id, u.is_active, u.must_change_password,
        u.created_at, u.updated_at, u.deleted_at, c.name AS company_name, ? AS status_date
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE ${employeeConditions.join(' AND ')} AND (
        u.deleted_at IS NULL OR EXISTS (
          SELECT 1 FROM employee_status_events day_event
          WHERE day_event.organization_id = u.organization_id AND day_event.employee_id = u.id
            AND day_event.status_date = ?
        ) OR EXISTS (
          SELECT 1 FROM employee_leaves day_leave
          WHERE day_leave.organization_id = u.organization_id AND day_leave.employee_id = u.id
            AND day_leave.leave_date = ? AND day_leave.leave_type = 'FULL_DAY'
            AND day_leave.cancelled_at IS NULL
        ))`
    : `WITH candidate_days AS (
        SELECT employee_id, status_date FROM employee_status_events
        WHERE organization_id = ? AND status_date BETWEEN ? AND ?
        GROUP BY employee_id, status_date
        UNION
        SELECT employee_id, leave_date AS status_date FROM employee_leaves
        WHERE organization_id = ? AND leave_date BETWEEN ? AND ?
          AND leave_type = 'FULL_DAY' AND cancelled_at IS NULL
        GROUP BY employee_id, leave_date
      )
      SELECT u.id, u.name, u.login_id, u.company_id, u.is_active, u.must_change_password,
        u.created_at, u.updated_at, u.deleted_at, c.name AS company_name, days.status_date
      FROM candidate_days days
      JOIN fms_users u ON u.id = days.employee_id
      JOIN fms_companies c ON c.id = u.company_id AND c.organization_id = u.organization_id
      WHERE ${employeeConditions.join(' AND ')}`;
  const candidateParams = view === 'daily'
    ? [date, ...employeeParams, date, date]
    : [owner.organizationId, from, to, owner.organizationId, from, to, ...employeeParams];
  const candidateOrder = 'status_date DESC, id ASC';
  const candidateCount = Number((await db.prepare(`SELECT COUNT(*) AS count FROM (${candidateBaseSql}) candidates`)
    .bind(...candidateParams).first<{ count: number }>())?.count ?? 0);
  const companies = await ownerCompanyAccess(owner, true);

  async function queryCandidatePage(limit: number, offset: number) {
    return db.prepare(`SELECT * FROM (${candidateBaseSql}) candidate_source
      ORDER BY ${candidateOrder} LIMIT ? OFFSET ?`)
      .bind(...candidateParams, limit, offset).all<WorkCandidateRow>();
  }

  async function queryCandidateChunk(limit: number, cursor: { statusDate: string; employeeId: number } | null) {
    const cursorSql = cursor
      ? 'WHERE status_date < ? OR (status_date = ? AND id > ?)' : '';
    const cursorParams = cursor ? [cursor.statusDate, cursor.statusDate, cursor.employeeId] : [];
    return db.prepare(`SELECT * FROM (${candidateBaseSql}) candidate_source ${cursorSql}
      ORDER BY ${candidateOrder} LIMIT ?`)
      .bind(...candidateParams, ...cursorParams, limit).all<WorkCandidateRow>();
  }

  async function hydrateCandidates(candidateRows: WorkCandidateRow[]): Promise<ReturnType<typeof workRecordDto>[]> {
    if (candidateRows.length === 0) return [];
    const selectedKeys = JSON.stringify(candidateRows.map((candidate) =>
      [Number(candidate.id), candidate.status_date]));
    const eventsResult = await db.prepare(`WITH selected(employee_id, status_date) AS (
        SELECT CAST(json_extract(value, '$[0]') AS INTEGER),
          CAST(json_extract(value, '$[1]') AS TEXT) FROM json_each(?)
      )
      SELECT e.id, e.organization_id, e.company_id, c.name AS company_name, e.employee_id,
        e.event_type, e.status_date, e.occurred_at, e.created_at, e.source, e.note, e.site_name,
        e.expected_end_time, e.correction_of_event_id, e.basis_event_id, e.admin_operation,
        actor.name AS actor_name
      FROM employee_status_events e
      JOIN selected ON selected.employee_id = e.employee_id AND selected.status_date = e.status_date
      JOIN fms_companies c ON c.id = e.company_id AND c.organization_id = e.organization_id
      JOIN fms_users actor ON actor.id = e.performed_by_user_id
        AND (actor.organization_id = e.organization_id OR actor.role = 'PLATFORM_ADMIN')
      WHERE e.organization_id = ?
      ORDER BY e.employee_id, e.status_date, e.occurred_at, e.id LIMIT 5001`)
      .bind(selectedKeys, owner.organizationId).all<EventRow>();
    if (eventsResult.results.length > 5_000) {
      if (candidateRows.length === 1) {
        throw new OperationError('한 직원의 일일 상세 이벤트가 너무 많습니다. 데이터 점검이 필요합니다.', 413);
      }
      const middle = Math.ceil(candidateRows.length / 2);
      return [
        ...await hydrateCandidates(candidateRows.slice(0, middle)),
        ...await hydrateCandidates(candidateRows.slice(middle)),
      ];
    }
    const leavesResult = await db.prepare(`WITH selected(employee_id, status_date) AS (
        SELECT CAST(json_extract(value, '$[0]') AS INTEGER),
          CAST(json_extract(value, '$[1]') AS TEXT) FROM json_each(?)
      )
      SELECT l.id, l.organization_id, l.company_id, c.name AS company_name, l.employee_id,
        l.leave_date, l.leave_type, l.source, l.created_at, l.updated_at, l.memo, l.cancelled_at,
        l.cancellation_reason, actor.name AS actor_name, cancelled.name AS cancelled_by_name
      FROM employee_leaves l
      JOIN selected ON selected.employee_id = l.employee_id AND selected.status_date = l.leave_date
      JOIN fms_companies c ON c.id = l.company_id AND c.organization_id = l.organization_id
      JOIN fms_users actor ON actor.id = COALESCE(l.updated_by_user_id, l.created_by_user_id)
        AND (actor.organization_id = l.organization_id OR actor.role = 'PLATFORM_ADMIN')
      LEFT JOIN fms_users cancelled ON cancelled.id = l.cancelled_by_user_id
      WHERE l.organization_id = ? AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
      ORDER BY l.employee_id, l.leave_date, l.id`)
      .bind(selectedKeys, owner.organizationId).all<LeaveRow>();
    const eventsByDay = new Map<string, EventRow[]>();
    for (const event of eventsResult.results) {
      const dayKey = key(Number(event.employee_id), event.status_date);
      const bucket = eventsByDay.get(dayKey) ?? [];
      bucket.push(event);
      eventsByDay.set(dayKey, bucket);
    }
    const leaveByDay = new Map(leavesResult.results.map((leave) =>
      [key(Number(leave.employee_id), leave.leave_date), leave] as const));
    return candidateRows.map((employee) => workRecordDto(employee, employee.status_date,
      eventsByDay.get(key(Number(employee.id), employee.status_date)) ?? [],
      leaveByDay.get(key(Number(employee.id), employee.status_date)) ?? null, today));
  }

  async function loadCandidatePage(limit: number, offset: number) {
    const candidateRows = await queryCandidatePage(limit, offset);
    return hydrateCandidates(candidateRows.results);
  }

  const matches = (row: ReturnType<typeof workRecordDto>) => {
    if (Number.isInteger(filters.companyId) && !row.companyIds.includes(Number(filters.companyId))) return false;
    if (filters.health && row.recordHealth !== filters.health) return false;
    if (filters.reviewOnly && !REVIEW_HEALTH_CODES.includes(row.recordHealth)) return false;
    if (filters.status && row.status !== filters.status) return false;
    if (filters.eventType && !row.timeline.some((event) => event.effective && event.eventType === filters.eventType)) return false;
    return true;
  };
  const derivedFiltering = Number.isInteger(filters.companyId) || Boolean(filters.health
    || filters.reviewOnly || filters.status || filters.eventType);
  if ((derivedFiltering || filters.exportAll) && candidateCount > 40_000) {
    throw new OperationError('조회 후보가 너무 많습니다. 기간, 회사 또는 직원을 좁혀 주세요.', 413);
  }
  if (!derivedFiltering && !filters.exportAll) {
    const pageCount = Math.max(1, Math.ceil(candidateCount / pageSize));
    const safePage = Math.min(page, pageCount);
    const items = await loadCandidatePage(pageSize, (safePage - 1) * pageSize);
    return {
      view, date, month, from, to, companies, items,
      pagination: { page: safePage, pageSize, total: candidateCount, pageCount },
    };
  }

  const selectedRows: ReturnType<typeof workRecordDto>[] = [];
  const tailRows: ReturnType<typeof workRecordDto>[] = [];
  const exportRows: ReturnType<typeof workRecordDto>[] = [];
  const requestedOffset = (page - 1) * pageSize;
  let total = 0;
  let exportEventCount = 0;
  const scanSize = 4_000;
  let cursor: { statusDate: string; employeeId: number } | null = null;
  while (true) {
    const candidates = await queryCandidateChunk(scanSize, cursor);
    if (candidates.results.length === 0) break;
    const lastCandidate = candidates.results.at(-1);
    cursor = lastCandidate ? { statusDate: lastCandidate.status_date, employeeId: Number(lastCandidate.id) } : null;
    const chunk = await hydrateCandidates(candidates.results);
    for (const row of chunk) {
      if (!matches(row)) continue;
      const acceptedIndex = total;
      total += 1;
      if (filters.exportAll) {
        exportRows.push(row);
        exportEventCount += row.timeline.length;
        if (exportRows.length > 10_000 || exportEventCount > 10_000) {
          throw new OperationError('내보낼 기록이 너무 많습니다. 회사나 검색 조건을 좁혀 주세요.', 413);
        }
      } else {
        if (acceptedIndex >= requestedOffset && acceptedIndex < requestedOffset + pageSize) selectedRows.push(row);
        tailRows.push(row);
        if (tailRows.length > pageSize) tailRows.shift();
      }
    }
    if (candidates.results.length < scanSize) break;
  }
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const lastPageLength = total === 0 ? 0 : total - (pageCount - 1) * pageSize;
  const items = filters.exportAll ? exportRows : safePage === page
    ? selectedRows : tailRows.slice(-lastPageLength);
  return {
    view,
    date,
    month,
    from,
    to,
    companies,
    items,
    pagination: { page: safePage, pageSize, total, pageCount },
  };
}

export async function getOwnerEmployeeDetail(owner: AppUser, employeeId: number) {
  await ensureSimpleDatabase();
  const row = await getSimpleD1().prepare(`SELECT u.id, u.name, u.login_id, u.company_id, u.is_active,
      u.must_change_password, u.created_at, u.updated_at, u.deleted_at, c.name AS company_name
    FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
      AND c.organization_id = u.organization_id
    WHERE u.organization_id = ? AND u.id = ? AND u.role = 'EMPLOYEE'`)
    .bind(owner.organizationId, employeeId).first<EmployeeRow>();
  if (!row) throw new OperationError('직원을 찾지 못했거나 관리 권한이 없습니다.', 404);
  return {
    id: Number(row.id),
    name: row.name,
    loginId: row.login_id,
    companyId: Number(row.company_id),
    companyName: row.company_name,
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

const CORRECTION_ACTIONS = [
  'EMPLOYEE_STATUS_CORRECT',
  'WORK_EVENT_ADD',
  'WORK_EVENT_TIME_CORRECT',
  'WORK_STATUS_CORRECT',
] as const;

export type CorrectionFilters = {
  from?: string;
  to?: string;
  companyId?: number;
  employee?: string;
  employeeId?: number;
  editor?: string;
  page?: number;
  pageSize?: number;
};

function jsonObject(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function correctionValue(data: Record<string, unknown>) {
  const event = typeof data.eventType === 'string' ? EVENT_LABELS[data.eventType as StatusEventType] ?? data.eventType : null;
  const status = typeof data.status === 'string' ? STATUS_LABELS[data.status as OwnerStatusCode] ?? data.status : null;
  const time = typeof data.time === 'string' ? data.time : typeof data.occurredAt === 'string'
    ? koreanTime(new Date(data.occurredAt)) : null;
  return [event ?? status, time].filter(Boolean).join(' · ') || '—';
}

export async function listOwnerCorrections(owner: AppUser, filters: CorrectionFilters = {}) {
  await ensureSimpleDatabase();
  if (filters.from !== undefined && !isIsoDate(filters.from)) throw new OperationError('조회 시작일을 확인해 주세요.');
  if (filters.to !== undefined && !isIsoDate(filters.to)) throw new OperationError('조회 종료일을 확인해 주세요.');
  if (filters.from && filters.to && filters.from > filters.to) throw new OperationError('조회 기간을 확인해 주세요.');
  if (Number.isInteger(filters.companyId)) await assertOwnerCompanyAccess(owner, Number(filters.companyId), true);
  const db = getSimpleD1();
  const conditions = [`a.organization_id = ?`, `a.action IN (${CORRECTION_ACTIONS.map(() => '?').join(',')})`];
  const params: unknown[] = [owner.organizationId, ...CORRECTION_ACTIONS];
  if (Number.isInteger(filters.companyId)) { conditions.push('a.company_id = ?'); params.push(filters.companyId); }
  if (Number.isInteger(filters.employeeId)) { conditions.push('a.target_id = ?'); params.push(filters.employeeId); }
  const employee = filters.employee?.trim().slice(0, 50);
  if (employee) { conditions.push('target.name LIKE ?'); params.push(`%${employee}%`); }
  const editor = filters.editor?.trim().slice(0, 50);
  if (editor) { conditions.push('actor.name LIKE ?'); params.push(`%${editor}%`); }
  if (isIsoDate(filters.from)) {
    conditions.push('a.created_at >= ?');
    params.push(new Date(`${filters.from}T00:00:00+09:00`).toISOString());
  }
  if (isIsoDate(filters.to)) {
    const nextDay = new Date(new Date(`${filters.to}T00:00:00+09:00`).getTime() + 86_400_000).toISOString();
    conditions.push('a.created_at < ?');
    params.push(nextDay);
  }
  const page = pageValue(filters.page);
  const pageSize = pageSizeValue(filters.pageSize);
  const where = conditions.join(' AND ');
  const count = await db.prepare(`SELECT COUNT(*) AS count FROM fms_audit_logs a
    JOIN fms_users target ON target.id = a.target_id AND target.organization_id = a.organization_id
    JOIN fms_users actor ON actor.id = a.actor_user_id
      AND (actor.organization_id = a.organization_id OR actor.role = 'PLATFORM_ADMIN')
    WHERE ${where}`).bind(...params).first<{ count: number }>();
  const total = Number(count?.count ?? 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const rows = await db.prepare(`SELECT a.id, a.company_id, a.target_id, a.action, a.before_json,
      a.after_json, a.reason, a.created_at, target.name AS employee_name,
      actor.name AS actor_name, company.name AS company_name
    FROM fms_audit_logs a
    JOIN fms_users target ON target.id = a.target_id AND target.organization_id = a.organization_id
    JOIN fms_users actor ON actor.id = a.actor_user_id
      AND (actor.organization_id = a.organization_id OR actor.role = 'PLATFORM_ADMIN')
    LEFT JOIN fms_companies company ON company.id = a.company_id
      AND company.organization_id = a.organization_id
    WHERE ${where} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`)
    .bind(...params, pageSize, (safePage - 1) * pageSize).all<Record<string, unknown>>();
  const items = rows.results.map((row) => {
    const before = jsonObject(String(row.before_json));
    const after = jsonObject(String(row.after_json));
    const statusDate = String(after.statusDate ?? before.statusDate ?? String(row.created_at).slice(0, 10));
    const action = String(row.action);
    return {
      id: Number(row.id),
      statusDate,
      employeeId: Number(row.target_id),
      employeeName: String(row.employee_name),
      companyId: Number(row.company_id),
      companyName: String(row.company_name ?? ''),
      item: action === 'WORK_EVENT_ADD' ? '누락 이벤트 추가'
        : action === 'WORK_EVENT_TIME_CORRECT' ? '이벤트 시간 정정'
          : action === 'WORK_STATUS_CORRECT' ? '상태 정정' : '상태 직접 변경',
      before: correctionValue(before),
      after: correctionValue(after),
      actorName: String(row.actor_name),
      reason: String(row.reason),
      createdAt: String(row.created_at),
      createdTime: koreanTime(new Date(String(row.created_at))),
    };
  });
  return {
    companies: await ownerCompanyAccess(owner, true),
    items,
    pagination: { page: safePage, pageSize, total, pageCount },
  };
}

type DayContext = {
  employee: EmployeeRow;
  events: EventRow[];
  leave: LeaveRow | null;
  summary: DailyAttendanceSummary;
  basis: EventRow | null;
};

async function readDayContext(db: D1Database, owner: AppUser, employeeId: number, statusDate: string): Promise<DayContext> {
  const [employee, eventsResult, leave] = await Promise.all([
    db.prepare(`SELECT u.id, u.name, u.login_id, u.company_id, u.is_active, u.must_change_password,
        u.created_at, u.updated_at, u.deleted_at, c.name AS company_name
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE u.organization_id = ? AND u.id = ? AND u.role = 'EMPLOYEE'`)
      .bind(owner.organizationId, employeeId).first<EmployeeRow>(),
    db.prepare(`SELECT e.id, e.organization_id, e.company_id, c.name AS company_name, e.employee_id,
        e.event_type, e.status_date, e.occurred_at, e.created_at, e.source, e.note, e.site_name,
        e.expected_end_time, e.correction_of_event_id, e.basis_event_id, e.admin_operation,
        actor.name AS actor_name
      FROM employee_status_events e
      JOIN fms_companies c ON c.id = e.company_id AND c.organization_id = e.organization_id
      JOIN fms_users actor ON actor.id = e.performed_by_user_id
        AND (actor.organization_id = e.organization_id OR actor.role = 'PLATFORM_ADMIN')
      WHERE e.organization_id = ? AND e.employee_id = ? AND e.status_date = ?
      ORDER BY e.occurred_at, e.id`).bind(owner.organizationId, employeeId, statusDate).all<EventRow>(),
    db.prepare(`SELECT l.id, l.organization_id, l.company_id, c.name AS company_name, l.employee_id,
        l.leave_date, l.leave_type, l.source, l.created_at, l.updated_at, l.memo, l.cancelled_at,
        l.cancellation_reason, actor.name AS actor_name, cancelled.name AS cancelled_by_name
      FROM employee_leaves l
      JOIN fms_companies c ON c.id = l.company_id AND c.organization_id = l.organization_id
      JOIN fms_users actor ON actor.id = COALESCE(l.updated_by_user_id, l.created_by_user_id)
        AND (actor.organization_id = l.organization_id OR actor.role = 'PLATFORM_ADMIN')
      LEFT JOIN fms_users cancelled ON cancelled.id = l.cancelled_by_user_id
      WHERE l.organization_id = ? AND l.employee_id = ? AND l.leave_date = ?
        AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
      ORDER BY l.id DESC LIMIT 1`).bind(owner.organizationId, employeeId, statusDate).first<LeaveRow>(),
  ]);
  if (!employee) throw new OperationError('직원을 찾지 못했거나 관리 권한이 없습니다.', 404);
  const events = eventsResult.results;
  const mappedLeave = leave ? mapLeave(leave) : null;
  return {
    employee,
    events,
    leave: leave ?? null,
    summary: summarizeAttendanceDay({
      statusDate,
      today: koreanDate(),
      events: events.map(mapEvent),
      leave: mappedLeave,
    }),
    basis: events.toSorted((left, right) => right.created_at.localeCompare(left.created_at) || right.id - left.id)[0] ?? null,
  };
}

function outsideFields(eventType: StatusEventType, siteName?: string, expectedEndTime?: string) {
  if (eventType !== 'OUTSIDE_START') return { siteName: null, expectedEndTime: null };
  const site = siteName?.trim().slice(0, 80) ?? '';
  const expected = expectedEndTime?.trim() ?? '';
  if (!site || !/^([01]\d|2[0-3]):[0-5]\d$/.test(expected)) {
    throw new OperationError('외근 현장명과 예상 종료시간을 입력해 주세요.');
  }
  return { siteName: site, expectedEndTime: expected };
}

async function handledAdminMutation(
  db: D1Database,
  owner: AppUser,
  requestKey: string,
  employeeId: number,
  action: string,
  requestFingerprint: string,
) {
  const row = await db.prepare(`SELECT actor_user_id, target_id, action, after_json FROM fms_audit_logs
    WHERE organization_id = ? AND request_key = ?`)
    .bind(owner.organizationId, `${requestKey}_audit`).first<Record<string, unknown>>();
  if (!row) return false;
  const storedFingerprint = jsonObject(String(row.after_json)).requestFingerprint;
  if (Number(row.actor_user_id) !== owner.id || Number(row.target_id) !== employeeId
    || String(row.action) !== action || storedFingerprint !== requestFingerprint) {
    throw new OperationError('요청 식별자가 이미 사용되었습니다.', 409);
  }
  return true;
}

function mutationFingerprint(value: Record<string, unknown>) {
  return JSON.stringify(value);
}

export type WorkCorrectionInput = {
  kind: 'ADD_EVENT' | 'TIME_CORRECTION' | 'STATUS_CORRECTION';
  employeeId: number;
  statusDate: string;
  eventId?: number;
  eventType?: StatusEventType;
  status?: Exclude<OwnerStatusCode, 'LEAVE'>;
  time: string;
  siteName?: string;
  expectedEndTime?: string;
  reason: string;
  requestKey: string;
  confirmConflict?: boolean;
};

export async function applyWorkCorrection(owner: AppUser, input: WorkCorrectionInput) {
  await ensureSimpleDatabase();
  if (!isIsoDate(input.statusDate)) throw new OperationError('근무 날짜를 확인해 주세요.');
  const occurredAt = koreanLocalDateTimeToIso(input.statusDate, input.time);
  if (!occurredAt) throw new OperationError('변경 시간을 확인해 주세요.');
  const db = getSimpleD1();
  const action = input.kind === 'ADD_EVENT' ? 'WORK_EVENT_ADD'
    : input.kind === 'TIME_CORRECTION' ? 'WORK_EVENT_TIME_CORRECT' : 'WORK_STATUS_CORRECT';
  const requestFingerprint = mutationFingerprint({ kind: input.kind, employeeId: input.employeeId,
    statusDate: input.statusDate, eventId: input.eventId ?? null, eventType: input.eventType ?? null,
    status: input.status ?? null, time: input.time, siteName: input.siteName?.trim() ?? null,
    expectedEndTime: input.expectedEndTime ?? null, reason: input.reason });
  if (await handledAdminMutation(db, owner, input.requestKey, input.employeeId, action, requestFingerprint)) {
    return { ok: true, replayed: true };
  }
  const context = await readDayContext(db, owner, input.employeeId, input.statusDate);
  if (new Date(occurredAt).getTime() > Date.now()) {
    throw new OperationError('미래 시각의 근무 이벤트는 등록할 수 없습니다.');
  }
  if ((input.kind === 'ADD_EVENT' || input.kind === 'STATUS_CORRECTION')
    && input.statusDate >= koreanDate() && (!context.employee.is_active || context.employee.deleted_at)) {
    throw new OperationError('비활성 또는 삭제된 직원에게 새 근무 상태를 등록할 수 없습니다.', 409);
  }
  if (context.leave && input.kind === 'STATUS_CORRECTION') {
    throw new OperationError('휴가일의 상태는 휴가관리에서 휴가를 취소한 뒤 정정해 주세요.', 409);
  }
  if (context.leave && input.kind === 'ADD_EVENT' && !input.confirmConflict) {
    return { ok: false, requiresConfirmation: true, code: 'LEAVE_CONFLICT',
      warning: '해당 날짜는 종일 휴가로 등록되어 있습니다. 근무 이벤트를 추가하면 검토 필요로 표시됩니다.' };
  }

  let eventType: StatusEventType;
  let correctionOfEventId: number | null = null;
  let adminOperation: EventRow['admin_operation'];
  let eventCompanyId = Number(context.basis?.company_id ?? context.leave?.company_id ?? context.employee.company_id);
  let siteName: string | null = null;
  let expectedEndTime: string | null = null;
  let targetEvent: EventRow | null = null;

  if (input.kind === 'ADD_EVENT') {
    if (!input.eventType || input.eventType === 'STATUS_RESET') throw new OperationError('추가할 이벤트를 선택해 주세요.');
    eventType = input.eventType;
    adminOperation = 'EVENT_ADD';
    ({ siteName, expectedEndTime } = outsideFields(eventType, input.siteName, input.expectedEndTime));
  } else if (input.kind === 'TIME_CORRECTION') {
    targetEvent = context.events.find((event) => Number(event.id) === Number(input.eventId)) ?? null;
    if (!targetEvent || !context.summary.factualEvents.some((event) => event.id === Number(targetEvent?.id))) {
      throw new OperationError('정정할 원본 이벤트를 찾지 못했거나 이미 정정되었습니다.', 404);
    }
    if (context.events.some((event) => event.admin_operation === 'TIME_CORRECTION'
      && Number(event.correction_of_event_id) === Number(targetEvent?.id))) {
      throw new OperationError('해당 이벤트는 이미 시간 정정되었습니다.', 409);
    }
    eventType = targetEvent.event_type;
    correctionOfEventId = Number(targetEvent.id);
    adminOperation = 'TIME_CORRECTION';
    eventCompanyId = Number(targetEvent.company_id);
    siteName = targetEvent.site_name;
    expectedEndTime = targetEvent.expected_end_time;
  } else {
    if (!input.status) throw new OperationError('변경할 상태를 선택해 주세요.');
    eventType = eventForAdminStatus(input.status);
    adminOperation = 'STATUS_CORRECTION';
    targetEvent = context.summary.lastEvent
      ? context.events.find((event) => Number(event.id) === context.summary.lastEvent?.id) ?? null : null;
    correctionOfEventId = targetEvent ? Number(targetEvent.id) : null;
    eventCompanyId = Number(targetEvent?.company_id ?? context.basis?.company_id
      ?? context.leave?.company_id ?? context.employee.company_id);
    ({ siteName, expectedEndTime } = outsideFields(eventType, input.siteName, input.expectedEndTime));
  }

  const now = new Date().toISOString();
  const projectedEvent: AttendanceEvent = {
    id: Math.max(1_000_000_000, ...context.events.map((event) => Number(event.id) + 1)),
    eventType,
    occurredAt,
    createdAt: now,
    source: 'ADMIN',
    note: input.reason,
    siteName,
    expectedEndTime,
    correctionOfEventId,
    basisEventId: context.basis?.id ?? null,
    adminOperation,
    actorName: owner.name,
  };
  const projected = summarizeAttendanceDay({
    statusDate: input.statusDate,
    today: koreanDate(),
    events: [...context.events.map(mapEvent), projectedEvent],
    leave: context.leave ? mapLeave(context.leave) : null,
  });
  if (projected.invalidSequence) {
    throw new OperationError('이 변경을 적용하면 근무 이벤트 순서가 맞지 않습니다.', 409);
  }
  if (input.kind === 'STATUS_CORRECTION' && projected.lastEvent?.id !== projectedEvent.id) {
    throw new OperationError('최종 상태 정정 시간은 기존 마지막 기록과 같거나 이후여야 합니다.', 409);
  }
  const before = {
    statusDate: input.statusDate,
    status: context.summary.displayStatus,
    eventRevisionId: context.basis?.id ?? null,
    eventId: targetEvent?.id ?? context.summary.lastEvent?.id ?? null,
    eventType: targetEvent?.event_type ?? context.summary.lastEvent?.eventType ?? null,
    occurredAt: targetEvent?.occurred_at ?? context.summary.lastEvent?.occurredAt ?? null,
    time: targetEvent ? koreanTime(new Date(targetEvent.occurred_at)) : null,
  };
  const after = {
    statusDate: input.statusDate,
    status: projected.displayStatus,
    eventType,
    occurredAt,
    time: input.time,
    siteName,
    expectedEndTime,
    correctedEventId: correctionOfEventId,
    requestFingerprint,
  };
  const lastEvent = projected.lastEvent;
  const dailySite = projected.displayStatus === 'OUTSIDE' ? lastEvent?.siteName ?? null : null;
  const dailyExpected = projected.displayStatus === 'OUTSIDE' ? lastEvent?.expectedEndTime ?? null : null;

  try {
    await db.batch([
      db.prepare(`INSERT INTO employee_status_events
      (organization_id, company_id, employee_id, event_type, status_date, occurred_at, created_at,
        performed_by_user_id, source, note, site_name, expected_end_time, correction_of_event_id,
        basis_event_id, admin_operation, request_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ADMIN', ?, ?, ?, ?, ?, ?, ?)`)
      .bind(owner.organizationId, eventCompanyId, input.employeeId, eventType, input.statusDate,
        occurredAt, now, owner.id, input.reason, siteName, expectedEndTime, correctionOfEventId,
        context.basis?.id ?? null, adminOperation, `${input.requestKey}_event`),
    db.prepare(`INSERT INTO daily_statuses
      (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, status_date) DO UPDATE SET status = excluded.status,
        site_name = excluded.site_name, expected_end_time = excluded.expected_end_time,
        updated_at = excluded.updated_at, organization_id = excluded.organization_id`)
      .bind(owner.organizationId, input.employeeId, input.statusDate, projected.displayStatus,
        dailySite, dailyExpected, now),
      auditStatement(db, {
      organizationId: owner.organizationId,
      companyId: eventCompanyId,
      actorUserId: owner.id,
      targetType: 'EMPLOYEE_WORK_RECORD',
      targetId: input.employeeId,
      action,
      requestKey: `${input.requestKey}_audit`,
      before,
      after,
      reason: input.reason,
      createdAt: now,
      }),
    ]);
  } catch (error) {
    if (await handledAdminMutation(db, owner, input.requestKey, input.employeeId, action, requestFingerprint)) {
      return { ok: true, replayed: true };
    }
    throw error;
  }
  return { ok: true, recordHealth: projected.recordHealth };
}

export type LeaveFilters = {
  month?: string;
  date?: string;
  companyId?: number;
  employee?: string;
  employeeId?: number;
  state?: 'ACTIVE' | 'CANCELLED' | 'ALL';
  page?: number;
  pageSize?: number;
};

export async function listOwnerLeaves(owner: AppUser, filters: LeaveFilters = {}) {
  await ensureSimpleDatabase();
  if (filters.month !== undefined && !isYearMonth(filters.month)) throw new OperationError('조회 월을 확인해 주세요.');
  if (filters.date !== undefined && !isIsoDate(filters.date)) throw new OperationError('조회 날짜를 확인해 주세요.');
  if (Number.isInteger(filters.companyId)) await assertOwnerCompanyAccess(owner, Number(filters.companyId), true);
  const today = koreanDate();
  const month = isYearMonth(filters.month) ? filters.month : today.slice(0, 7);
  const range = monthDateRange(month);
  const conditions = ['l.organization_id = ?', "l.leave_type = 'FULL_DAY'"];
  const params: unknown[] = [owner.organizationId];
  if (isIsoDate(filters.date)) { conditions.push('l.leave_date = ?'); params.push(filters.date); }
  else { conditions.push('l.leave_date BETWEEN ? AND ?'); params.push(range.from, range.to); }
  if (Number.isInteger(filters.companyId)) { conditions.push('l.company_id = ?'); params.push(filters.companyId); }
  if (Number.isInteger(filters.employeeId)) { conditions.push('l.employee_id = ?'); params.push(filters.employeeId); }
  const employee = filters.employee?.trim().slice(0, 50);
  if (employee) { conditions.push('target.name LIKE ?'); params.push(`%${employee}%`); }
  const state = filters.state ?? 'ACTIVE';
  if (state === 'ACTIVE') conditions.push('l.cancelled_at IS NULL');
  if (state === 'CANCELLED') conditions.push('l.cancelled_at IS NOT NULL');
  const requestedPage = pageValue(filters.page);
  const pageSize = pageSizeValue(filters.pageSize);
  const db = getSimpleD1();
  const where = conditions.join(' AND ');
  const [count, companies] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS count FROM employee_leaves l
      JOIN fms_users target ON target.id = l.employee_id AND target.organization_id = l.organization_id
      WHERE ${where}`).bind(...params).first<{ count: number }>(),
    ownerCompanyAccess(owner, true),
  ]);
  const total = Number(count?.count ?? 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const rows = await db.prepare(`SELECT l.id, l.organization_id, l.company_id, company.name AS company_name,
      l.employee_id, target.name AS employee_name, l.leave_date, l.leave_type, l.source,
      l.created_at, l.updated_at, l.memo, l.cancelled_at, l.cancellation_reason,
      creator.name AS actor_name, cancelled.name AS cancelled_by_name
    FROM employee_leaves l
    JOIN fms_users target ON target.id = l.employee_id AND target.organization_id = l.organization_id
    JOIN fms_companies company ON company.id = l.company_id AND company.organization_id = l.organization_id
    JOIN fms_users creator ON creator.id = l.created_by_user_id
    LEFT JOIN fms_users cancelled ON cancelled.id = l.cancelled_by_user_id
    WHERE ${where} ORDER BY l.leave_date DESC, target.name, l.id DESC LIMIT ? OFFSET ?`)
    .bind(...params, pageSize, (page - 1) * pageSize).all<Record<string, unknown>>();
  const pageKeys = rows.results.map((row) => ({
    employeeId: Number(row.employee_id),
    statusDate: String(row.leave_date),
  }));
  const eventConditions = pageKeys.map(() => '(e.employee_id = ? AND e.status_date = ?)');
  const eventParams = pageKeys.flatMap((entry) => [entry.employeeId, entry.statusDate]);
  const workEvents = eventConditions.length === 0 ? [] : (await db.prepare(`SELECT e.id, e.organization_id,
      e.company_id, company.name AS company_name, e.employee_id, e.event_type, e.status_date,
      e.occurred_at, e.created_at, e.source, e.note, e.site_name, e.expected_end_time,
      e.correction_of_event_id, e.basis_event_id, e.admin_operation, actor.name AS actor_name
    FROM employee_status_events e
    JOIN fms_companies company ON company.id = e.company_id AND company.organization_id = e.organization_id
    JOIN fms_users actor ON actor.id = e.performed_by_user_id
      AND (actor.organization_id = e.organization_id OR actor.role = 'PLATFORM_ADMIN')
    WHERE e.organization_id = ? AND (${eventConditions.join(' OR ')})
    ORDER BY e.employee_id, e.status_date, e.occurred_at, e.id`)
    .bind(owner.organizationId, ...eventParams).all<EventRow>()).results;
  const eventsByDay = new Map<string, EventRow[]>();
  for (const event of workEvents) {
    const eventKey = key(Number(event.employee_id), event.status_date);
    eventsByDay.set(eventKey, [...(eventsByDay.get(eventKey) ?? []), event]);
  }
  return {
    month,
    companies,
    items: rows.results.map((row) => {
      const dayEvents = eventsByDay.get(key(Number(row.employee_id), String(row.leave_date))) ?? [];
      const summary = summarizeAttendanceDay({
        statusDate: String(row.leave_date),
        today,
        events: dayEvents.map(mapEvent),
        leave: null,
      });
      return {
        id: Number(row.id),
        employeeId: Number(row.employee_id),
        employeeName: String(row.employee_name),
        companyId: Number(row.company_id),
        companyName: String(row.company_name),
        leaveDate: String(row.leave_date),
        leaveType: String(row.leave_type),
        leaveTypeLabel: '종일 휴가',
        memo: String(row.memo ?? ''),
        source: String(row.source),
        actorName: String(row.actor_name),
        updatedAt: String(row.updated_at),
        cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
        cancelledByName: row.cancelled_by_name ? String(row.cancelled_by_name) : null,
        cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : null,
        workEventCount: summary.factualEvents.filter((event) => event.eventType !== 'STATUS_RESET').length,
      };
    }),
    pagination: { page, pageSize, total, pageCount },
  };
}

export type LeaveMutationInput = {
  action: 'REGISTER' | 'UPDATE' | 'CANCEL';
  leaveId?: number;
  employeeId?: number;
  leaveDate?: string;
  memo?: string;
  reason: string;
  requestKey: string;
  confirmConflict?: boolean;
};

export async function applyLeaveMutation(owner: AppUser, input: LeaveMutationInput) {
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  if (input.action === 'REGISTER') {
    const employeeId = Number(input.employeeId);
    const statusDate = input.leaveDate ?? '';
    if (!Number.isInteger(employeeId) || !isIsoDate(statusDate)) throw new OperationError('직원과 휴가 날짜를 확인해 주세요.');
    const memo = input.memo?.trim().slice(0, 300) ?? '';
    const requestFingerprint = mutationFingerprint({ action: input.action, employeeId, statusDate,
      memo, reason: input.reason });
    if (await handledAdminMutation(db, owner, input.requestKey, employeeId, 'LEAVE_REGISTER', requestFingerprint)) {
      return { ok: true, replayed: true };
    }
    const context = await readDayContext(db, owner, employeeId, statusDate);
    if (statusDate >= koreanDate() && (!context.employee.is_active || context.employee.deleted_at)) {
      throw new OperationError('비활성 또는 삭제된 직원에게 휴가를 등록할 수 없습니다.', 409);
    }
    if (context.leave) throw new OperationError('해당 날짜에 이미 휴가가 등록되어 있습니다.', 409);
    const workEventCount = context.summary.factualEvents.filter((event) => event.eventType !== 'STATUS_RESET').length;
    if (workEventCount > 0 && !input.confirmConflict) {
      return { ok: false, requiresConfirmation: true, code: 'WORK_EVENT_CONFLICT',
        warning: '해당 날짜에 근무 기록이 있습니다. 휴가를 등록하면 검토 필요로 표시됩니다.' };
    }
    const action = 'LEAVE_REGISTER';
    const now = new Date().toISOString();
    const companyId = Number(context.events.at(0)?.company_id ?? context.employee.company_id);
    const before = { statusDate, status: context.summary.displayStatus,
      eventId: context.summary.lastEvent?.id ?? null, eventRevisionId: context.basis?.id ?? null,
      leaveId: null, leaveUpdatedAt: null };
    const after = { statusDate, status: 'LEAVE', leaveType: 'FULL_DAY', memo, workEventCount, requestFingerprint };
    try {
      await db.batch([
        auditStatement(db, { organizationId: owner.organizationId, companyId, actorUserId: owner.id,
        targetType: 'EMPLOYEE_LEAVE', targetId: employeeId, action,
        requestKey: `${input.requestKey}_audit`, before, after, reason: input.reason, createdAt: now }),
        db.prepare(`INSERT INTO employee_leaves
        (organization_id, company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
          created_at, updated_by_user_id, updated_at, memo, request_key)
        VALUES (?, ?, ?, ?, 'FULL_DAY', 'ADMIN', ?, ?, ?, ?, ?, ?)`)
        .bind(owner.organizationId, companyId, employeeId, statusDate, owner.id, now, owner.id, now,
          memo, `${input.requestKey}_leave`),
        db.prepare(`INSERT INTO daily_statuses
        (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
        VALUES (?, ?, ?, 'LEAVE', NULL, NULL, ?)
        ON CONFLICT(user_id, status_date) DO UPDATE SET status = 'LEAVE', site_name = NULL,
          expected_end_time = NULL, updated_at = excluded.updated_at,
          organization_id = excluded.organization_id`)
          .bind(owner.organizationId, employeeId, statusDate, now),
      ]);
    } catch (error) {
      if (await handledAdminMutation(db, owner, input.requestKey, employeeId, action, requestFingerprint)) {
        return { ok: true, replayed: true };
      }
      throw error;
    }
    return { ok: true, conflictTracked: workEventCount > 0 };
  }

  const leaveId = Number(input.leaveId);
  if (!Number.isInteger(leaveId)) throw new OperationError('휴가 기록을 확인해 주세요.');
  const leave = await db.prepare(`SELECT l.*, target.name AS employee_name FROM employee_leaves l
    JOIN fms_users target ON target.id = l.employee_id AND target.organization_id = l.organization_id
    WHERE l.organization_id = ? AND l.id = ? AND l.leave_type = 'FULL_DAY'`)
    .bind(owner.organizationId, leaveId).first<Record<string, unknown>>();
  if (!leave) throw new OperationError('휴가 기록을 찾지 못했거나 관리 권한이 없습니다.', 404);
  const employeeId = Number(leave.employee_id);
  const statusDate = String(leave.leave_date);
  const action = input.action === 'UPDATE' ? 'LEAVE_UPDATE' : 'LEAVE_CANCEL';
  const requestFingerprint = mutationFingerprint({ action: input.action, leaveId,
    memo: input.action === 'UPDATE' ? input.memo?.trim().slice(0, 300) ?? '' : null,
    reason: input.reason });
  if (await handledAdminMutation(db, owner, input.requestKey, employeeId, action, requestFingerprint)) {
    return { ok: true, replayed: true };
  }
  if (leave.cancelled_at) throw new OperationError('이미 취소된 휴가입니다.', 409);
  const context = await readDayContext(db, owner, employeeId, statusDate);
  const now = new Date().toISOString();
  const before = { statusDate, status: context.summary.displayStatus,
    eventId: context.summary.lastEvent?.id ?? null, eventRevisionId: context.basis?.id ?? null,
    leaveId, leaveUpdatedAt: String(leave.updated_at), memo: String(leave.memo ?? '') };
  if (input.action === 'UPDATE') {
    const memo = input.memo?.trim().slice(0, 300) ?? '';
    try {
      await db.batch([
        auditStatement(db, { organizationId: owner.organizationId, companyId: Number(leave.company_id),
        actorUserId: owner.id, targetType: 'EMPLOYEE_LEAVE', targetId: employeeId, action,
        requestKey: `${input.requestKey}_audit`, before,
        after: { ...before, memo, requestFingerprint }, reason: input.reason, createdAt: now }),
        db.prepare(`UPDATE employee_leaves SET memo = ?, updated_by_user_id = ?, updated_at = ?
        WHERE organization_id = ? AND id = ? AND cancelled_at IS NULL`)
          .bind(memo, owner.id, now, owner.organizationId, leaveId),
      ]);
    } catch (error) {
      if (await handledAdminMutation(db, owner, input.requestKey, employeeId, action, requestFingerprint)) {
        return { ok: true, replayed: true };
      }
      throw error;
    }
    return { ok: true };
  }

  const projected = summarizeAttendanceDay({ statusDate, today: koreanDate(),
    events: context.events.map(mapEvent), leave: null });
  const lastEvent = projected.lastEvent;
  try {
    await db.batch([
      auditStatement(db, { organizationId: owner.organizationId, companyId: Number(leave.company_id),
      actorUserId: owner.id, targetType: 'EMPLOYEE_LEAVE', targetId: employeeId, action,
      requestKey: `${input.requestKey}_audit`, before,
      after: { statusDate, status: projected.displayStatus, leaveCancelled: true, cancelledAt: now,
        requestFingerprint },
      reason: input.reason, createdAt: now }),
      db.prepare(`UPDATE employee_leaves SET cancelled_at = ?, cancellation_reason = ?,
      cancelled_by_user_id = ?, updated_by_user_id = ?, updated_at = ?
      WHERE organization_id = ? AND id = ? AND cancelled_at IS NULL`)
      .bind(now, input.reason, owner.id, owner.id, now, owner.organizationId, leaveId),
      db.prepare(`INSERT INTO daily_statuses
      (organization_id, user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, status_date) DO UPDATE SET status = excluded.status,
        site_name = excluded.site_name, expected_end_time = excluded.expected_end_time,
        updated_at = excluded.updated_at, organization_id = excluded.organization_id`)
      .bind(owner.organizationId, employeeId, statusDate, projected.displayStatus,
        projected.displayStatus === 'OUTSIDE' ? lastEvent?.siteName ?? null : null,
          projected.displayStatus === 'OUTSIDE' ? lastEvent?.expectedEndTime ?? null : null, now),
    ]);
  } catch (error) {
    if (await handledAdminMutation(db, owner, input.requestKey, employeeId, action, requestFingerprint)) {
      return { ok: true, replayed: true };
    }
    throw error;
  }
  return { ok: true };
}
