export const DAILY_STATUS_CODES = ['WORK', 'OUTSIDE', 'LEAVE'] as const;
export type DailyStatusCode = (typeof DAILY_STATUS_CODES)[number];
export type OwnerStatusCode = DailyStatusCode | 'UNREGISTERED';

export const STATUS_LABELS: Record<OwnerStatusCode, string> = {
  WORK: '출근',
  OUTSIDE: '외근',
  LEAVE: '휴가',
  UNREGISTERED: '미등록',
};

type StatusInput = { status?: string; siteName?: string; expectedEndTime?: string };
type NormalizedStatus = { status: OwnerStatusCode; siteName: string | null; expectedEndTime: string | null };
export type StatusValidationResult =
  | { ok: true; value: NormalizedStatus }
  | { ok: false; error: string };

export function normalizeStatusInput(input: StatusInput, allowUnregistered = false): StatusValidationResult {
  const allowed = allowUnregistered ? [...DAILY_STATUS_CODES, 'UNREGISTERED'] : DAILY_STATUS_CODES;
  if (!allowed.includes(input.status as DailyStatusCode & 'UNREGISTERED')) {
    return { ok: false, error: '상태를 다시 선택해 주세요.' };
  }

  const status = input.status as OwnerStatusCode;
  if (status === 'UNREGISTERED') {
    return { ok: true, value: { status, siteName: null, expectedEndTime: null } };
  }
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
