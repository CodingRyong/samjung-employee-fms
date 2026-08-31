export const WORK_STATUS_CODES = ['UNREGISTERED', 'WORKING', 'OUTSIDE', 'OFF_WORK'] as const;
export type WorkStatusCode = (typeof WORK_STATUS_CODES)[number];

export const DISPLAY_STATUS_CODES = [...WORK_STATUS_CODES, 'LEAVE'] as const;
export type OwnerStatusCode = (typeof DISPLAY_STATUS_CODES)[number];
export type DailyStatusCode = Exclude<OwnerStatusCode, 'UNREGISTERED'>;

export const EMPLOYEE_EVENT_TYPES = ['CLOCK_IN', 'OUTSIDE_START', 'OUTSIDE_END', 'CLOCK_OUT'] as const;
export type EmployeeEventType = (typeof EMPLOYEE_EVENT_TYPES)[number];
export const STATUS_EVENT_TYPES = [...EMPLOYEE_EVENT_TYPES, 'STATUS_RESET'] as const;
export type StatusEventType = (typeof STATUS_EVENT_TYPES)[number];
export type StatusEventSource = 'EMPLOYEE' | 'ADMIN' | 'MIGRATION';
export type EmployeeAction = EmployeeEventType | 'LEAVE_FULL_DAY';

export const STATUS_LABELS: Record<OwnerStatusCode, string> = {
  UNREGISTERED: '미등록',
  WORKING: '출근',
  OUTSIDE: '외근',
  OFF_WORK: '퇴근',
  LEAVE: '휴가',
};

export const EVENT_LABELS: Record<StatusEventType, string> = {
  CLOCK_IN: '출근',
  OUTSIDE_START: '외근 시작',
  OUTSIDE_END: '외근 종료',
  CLOCK_OUT: '퇴근',
  STATUS_RESET: '미등록 수정',
};

const EVENT_RESULT_STATUS: Record<StatusEventType, WorkStatusCode> = {
  CLOCK_IN: 'WORKING',
  OUTSIDE_START: 'OUTSIDE',
  OUTSIDE_END: 'WORKING',
  CLOCK_OUT: 'OFF_WORK',
  STATUS_RESET: 'UNREGISTERED',
};

export function workStatusFromEvent(eventType: string | null | undefined): WorkStatusCode {
  return eventType && eventType in EVENT_RESULT_STATUS
    ? EVENT_RESULT_STATUS[eventType as StatusEventType]
    : 'UNREGISTERED';
}

export function employeeTransitionError(
  currentStatus: WorkStatusCode,
  eventType: EmployeeEventType,
  hasFullDayLeave = false,
) {
  if (hasFullDayLeave) return '휴가일에는 근무 상태를 변경할 수 없습니다.';
  const allowed = (
    (currentStatus === 'UNREGISTERED' && eventType === 'CLOCK_IN')
    || (currentStatus === 'WORKING' && (eventType === 'OUTSIDE_START' || eventType === 'CLOCK_OUT'))
    || (currentStatus === 'OUTSIDE' && (eventType === 'OUTSIDE_END' || eventType === 'CLOCK_OUT'))
  );
  if (allowed) return null;
  if (currentStatus === 'OFF_WORK') return '오늘 퇴근이 완료되어 상태를 다시 변경할 수 없습니다.';
  return '현재 상태에서는 요청한 처리를 할 수 없습니다.';
}

export function statusAfterEvent(eventType: StatusEventType) {
  return EVENT_RESULT_STATUS[eventType];
}

export function eventForAdminStatus(status: WorkStatusCode): StatusEventType {
  if (status === 'WORKING') return 'CLOCK_IN';
  if (status === 'OUTSIDE') return 'OUTSIDE_START';
  if (status === 'OFF_WORK') return 'CLOCK_OUT';
  return 'STATUS_RESET';
}

type StatusInput = { status?: string; siteName?: string; expectedEndTime?: string };
type NormalizedStatus = { status: OwnerStatusCode; siteName: string | null; expectedEndTime: string | null };
export type StatusValidationResult =
  | { ok: true; value: NormalizedStatus }
  | { ok: false; error: string };

export function normalizeStatusInput(input: StatusInput, allowUnregistered = false): StatusValidationResult {
  const requested = input.status === 'WORK' ? 'WORKING' : input.status;
  if (!DISPLAY_STATUS_CODES.includes(requested as OwnerStatusCode)
    || (!allowUnregistered && requested === 'UNREGISTERED')) {
    return { ok: false, error: '상태를 다시 선택해 주세요.' };
  }

  const status = requested as OwnerStatusCode;
  if (status !== 'OUTSIDE') {
    return { ok: true, value: { status, siteName: null, expectedEndTime: null } };
  }

  const siteName = input.siteName?.trim().slice(0, 80) ?? '';
  const expectedEndTime = input.expectedEndTime?.trim() ?? '';
  if (!siteName || !/^([01]\d|2[0-3]):[0-5]\d$/.test(expectedEndTime)) {
    return { ok: false, error: '외근 현장명과 예상 종료시간을 입력해 주세요.' };
  }
  return { ok: true, value: { status, siteName, expectedEndTime } };
}

export function normalizeAdminReason(value: unknown) {
  const reason = typeof value === 'string' ? value.trim().slice(0, 300) : '';
  return reason.length >= 2 ? reason : null;
}

export function isEmployeeAction(value: unknown): value is EmployeeAction {
  return typeof value === 'string'
    && ([...EMPLOYEE_EVENT_TYPES, 'LEAVE_FULL_DAY'] as string[]).includes(value);
}

export function isRequestKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(value);
}
