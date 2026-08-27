import { NextResponse } from 'next/server';

export function legacyRouteGone() {
  return NextResponse.json(
    { error: '사용이 종료된 기능입니다. 현재 FMS 화면을 이용해 주세요.' },
    { status: 410 },
  );
}
