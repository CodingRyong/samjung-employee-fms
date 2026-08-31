import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { EVENT_LABELS } from '@/app/lib/fms-domain';
import { buildXlsx, safeExportFilename } from '@/app/lib/xlsx';
import { listOwnerWorkRecords } from '@/db/admin-operations';
import { operationErrorResponse } from '@/db/fms-operations';

const EXPORT_ROW_LIMIT = 10_000;

function contentDispositionFilename(value: string) {
  return encodeURIComponent(value).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

function numberParam(search: URLSearchParams, name: string) {
  const value = search.get(name);
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

export async function GET(request: Request) {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  if (auth.user.role !== 'ORG_ADMIN') {
    return NextResponse.json({ error: '조직 관리자만 근무현황을 내보낼 수 있습니다.' }, { status: 403 });
  }
  const search = new URL(request.url).searchParams;
  try {
    const records = await listOwnerWorkRecords(auth.user, {
      view: 'monthly',
      month: search.get('month') ?? undefined,
      companyId: numberParam(search, 'company'),
      employee: search.get('employee') ?? undefined,
      exportAll: true,
    });
    if (records.items.length > EXPORT_ROW_LIMIT) {
      return NextResponse.json({ error: '내보낼 기록이 너무 많습니다. 회사나 검색 조건을 좁혀 주세요.' }, { status: 413 });
    }
    const summaryRows = records.items.map((item) => [
      item.statusDate,
      item.employeeName,
      item.companyName,
      item.firstClockIn ?? '',
      item.lastClockOut ?? '',
      item.outsideCount,
      item.leave ? '종일 휴가' : '',
      item.recordHealthLabel,
      item.corrected ? '예' : '아니오',
    ]);
    const rawRows = records.items.flatMap((item) => item.timeline.map((event) => [
      item.statusDate,
      item.employeeName,
      event.companyName,
      EVENT_LABELS[event.eventType],
      event.time,
      event.source === 'ADMIN' ? '관리자' : event.source === 'MIGRATION' ? '기존 이관' : '직원',
      event.corrected ? '예' : '아니오',
      event.effective ? '유효' : '정정 전 원본',
    ]));
    if (rawRows.length > EXPORT_ROW_LIMIT) {
      return NextResponse.json({ error: '상세 이벤트가 너무 많습니다. 회사나 검색 조건을 좁혀 주세요.' }, { status: 413 });
    }
    const workbook = buildXlsx([
      { name: '월별 근무현황', rows: [
        ['날짜', '직원명', '회사', '최초 출근', '최종 퇴근', '외근 횟수', '휴가 여부', '기록 상태', '관리자 수정 여부'],
        ...summaryRows,
      ] },
      { name: '원본 이벤트', rows: [
        ['날짜', '직원명', '회사', 'Event Type', '발생시각', 'Source', '관리자 수정 여부', '기록 구분'],
        ...rawRows,
      ] },
    ]);
    const filename = safeExportFilename(auth.user.organizationName, records.month);
    const responseBody = Uint8Array.from(workbook).buffer;
    return new NextResponse(responseBody, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="FMS_attendance_${records.month}.xlsx"; filename*=UTF-8''${contentDispositionFilename(filename)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof Error && (error.message === 'XLSX_ROW_LIMIT' || error.message === 'XLSX_SIZE_LIMIT')) {
      return NextResponse.json({ error: '내보낼 기록이 너무 많습니다. 조건을 좁혀 주세요.' }, { status: 413 });
    }
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
