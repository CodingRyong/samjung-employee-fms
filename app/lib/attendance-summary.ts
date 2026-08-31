import {
  employeeTransitionError,
  statusAfterEvent,
  type OwnerStatusCode,
  type StatusEventSource,
  type StatusEventType,
  type WorkStatusCode,
} from './fms-domain.ts';

export const RECORD_HEALTH_CODES = [
  'NORMAL',
  'MISSING_CLOCK_OUT',
  'OPEN_OUTSIDE',
  'LEAVE_CONFLICT',
  'ADMIN_CORRECTED',
  'INVALID_SEQUENCE',
] as const;

export type RecordHealth = (typeof RECORD_HEALTH_CODES)[number];

export const RECORD_HEALTH_LABELS: Record<RecordHealth, string> = {
  NORMAL: '정상',
  MISSING_CLOCK_OUT: '퇴근 누락',
  OPEN_OUTSIDE: '외근 미종료',
  LEAVE_CONFLICT: '휴가·근무 충돌',
  ADMIN_CORRECTED: '관리자 정정',
  INVALID_SEQUENCE: '순서 확인 필요',
};

export const REVIEW_HEALTH_CODES: RecordHealth[] = [
  'MISSING_CLOCK_OUT',
  'OPEN_OUTSIDE',
  'LEAVE_CONFLICT',
  'INVALID_SEQUENCE',
];

export type AttendanceEvent = {
  id: number;
  eventType: StatusEventType;
  occurredAt: string;
  createdAt?: string;
  source: StatusEventSource;
  note: string;
  siteName: string | null;
  expectedEndTime: string | null;
  correctionOfEventId: number | null;
  basisEventId?: number | null;
  adminOperation?: 'EVENT_ADD' | 'TIME_CORRECTION' | 'STATUS_CORRECTION' | null;
  actorName?: string | null;
};

export type AttendanceLeave = {
  id: number;
  leaveType: 'FULL_DAY' | 'AM_HALF' | 'PM_HALF';
  memo: string;
  source: StatusEventSource;
  updatedAt: string;
  actorName?: string | null;
};

export type DailyAttendanceSummary = {
  statusDate: string;
  firstClockIn: AttendanceEvent | null;
  lastClockOut: AttendanceEvent | null;
  outsideCount: number;
  lastEvent: AttendanceEvent | null;
  displayStatus: OwnerStatusCode;
  workStatus: WorkStatusCode;
  leave: AttendanceLeave | null;
  recordHealth: RecordHealth;
  corrected: boolean;
  invalidSequence: boolean;
  effectiveEvents: AttendanceEvent[];
  factualEvents: AttendanceEvent[];
};

function compareEvents(left: AttendanceEvent, right: AttendanceEvent) {
  return left.occurredAt.localeCompare(right.occurredAt) || left.id - right.id;
}

function resolvedAdminOperation(event: AttendanceEvent) {
  if (event.adminOperation) return event.adminOperation;
  return event.source === 'ADMIN' ? 'STATUS_CORRECTION' : null;
}

export function effectiveAttendanceEvents(events: AttendanceEvent[]) {
  const superseded = new Set(
    events.flatMap((event) => resolvedAdminOperation(event) === 'TIME_CORRECTION'
      && event.correctionOfEventId != null ? [event.correctionOfEventId] : []),
  );
  return events.filter((event) => !superseded.has(event.id)).toSorted(compareEvents);
}

function isStateOverride(event: AttendanceEvent) {
  return resolvedAdminOperation(event) === 'STATUS_CORRECTION';
}

export function summarizeAttendanceDay(input: {
  statusDate: string;
  today: string;
  events: AttendanceEvent[];
  leave: AttendanceLeave | null;
}): DailyAttendanceSummary {
  const effectiveEvents = effectiveAttendanceEvents(input.events);
  const factualEvents = effectiveEvents.filter((event) => resolvedAdminOperation(event) !== 'STATUS_CORRECTION');
  let workStatus: WorkStatusCode = 'UNREGISTERED';
  let invalidSequence = false;

  for (const event of effectiveEvents) {
    const override = isStateOverride(event);
    if (event.eventType === 'STATUS_RESET' || override) {
      workStatus = statusAfterEvent(event.eventType);
      continue;
    }
    if (employeeTransitionError(workStatus, event.eventType)) invalidSequence = true;
    workStatus = statusAfterEvent(event.eventType);
  }

  const firstClockIn = factualEvents.find((event) => event.eventType === 'CLOCK_IN') ?? null;
  const lastClockOut = factualEvents.findLast((event) => event.eventType === 'CLOCK_OUT') ?? null;
  const lastEvent = effectiveEvents.at(-1) ?? null;
  const outsideCount = factualEvents.filter((event) => event.eventType === 'OUTSIDE_START').length;
  const corrected = input.events.some((event) => event.source === 'ADMIN');
  const displayStatus: OwnerStatusCode = input.leave ? 'LEAVE' : workStatus;
  const isPast = input.statusDate < input.today;

  let recordHealth: RecordHealth = 'NORMAL';
  const hasWorkEvent = factualEvents.some((event) => event.eventType !== 'STATUS_RESET');
  if (input.leave && hasWorkEvent) recordHealth = 'LEAVE_CONFLICT';
  else if (invalidSequence) recordHealth = 'INVALID_SEQUENCE';
  else if (isPast && workStatus === 'OUTSIDE') recordHealth = 'OPEN_OUTSIDE';
  else if (isPast && firstClockIn && !lastClockOut) recordHealth = 'MISSING_CLOCK_OUT';
  else if (corrected) recordHealth = 'ADMIN_CORRECTED';

  return {
    statusDate: input.statusDate,
    firstClockIn,
    lastClockOut,
    outsideCount,
    lastEvent,
    displayStatus,
    workStatus,
    leave: input.leave,
    recordHealth,
    corrected,
    invalidSequence,
    effectiveEvents,
    factualEvents,
  };
}

export function isRecordHealth(value: unknown): value is RecordHealth {
  return typeof value === 'string' && (RECORD_HEALTH_CODES as readonly string[]).includes(value);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isYearMonth(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  return isIsoDate(`${value}-01`);
}

export function monthDateRange(month: string) {
  if (!isYearMonth(month)) throw new Error('INVALID_MONTH');
  const [year, monthNumber] = month.split('-').map(Number);
  const endDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(endDay).padStart(2, '0')}` };
}

export function koreanLocalDateTimeToIso(date: string, time: string) {
  if (!isIsoDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const parsed = new Date(`${date}T${time}:00+09:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
