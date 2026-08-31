import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { buildXlsx, safeExportFilename } from '../app/lib/xlsx.ts';

test('XLSX는 Excel OOXML 구조와 한글 두 시트를 생성한다', () => {
  const bytes = buildXlsx([
    { name: '월별 근무현황', rows: [['직원명', '메모'], ['박영수', '정상 & 확인']] },
    { name: '원본 이벤트', rows: [['Event Type', '값'], ['CLOCK_IN', '=2+3']] },
  ]);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const files = unzipSync(bytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
    assert.ok(files[name], name);
  }
  const workbook = strFromU8(files['xl/workbook.xml']);
  const summary = strFromU8(files['xl/worksheets/sheet1.xml']);
  const events = strFromU8(files['xl/worksheets/sheet2.xml']);
  assert.match(workbook, /월별 근무현황/);
  assert.match(workbook, /원본 이벤트/);
  assert.match(summary, /박영수/);
  assert.match(summary, /정상 &amp; 확인/);
  assert.match(events, /<c r="B2" t="inlineStr">/);
  assert.match(events, /=2\+3/);
  assert.doesNotMatch(events, /<f>/);
});

test('빈 데이터 workbook과 안전한 한글 파일명을 지원한다', () => {
  const bytes = buildXlsx([{ name: '월별 근무현황', rows: [
    ['날짜', '직원명', '회사', '최초 출근', '최종 퇴근', '외근 횟수', '휴가 여부', '기록 상태', '관리자 수정 여부'],
  ] }]);
  assert.ok(bytes.byteLength > 0);
  assert.equal(safeExportFilename('삼정/O\'Reilly', '2026-08'), "FMS_근무현황_삼정O'Reilly_2026-08.xlsx");
});
