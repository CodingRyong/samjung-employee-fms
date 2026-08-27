'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';

type ModuleKind = 'tasks' | 'sites' | 'schedule' | 'employees' | 'admin';

const taskRows = [
  [1, '동탄 물류센터 주간 공정 점검', '현장운영 / 점검', '김도윤', '화성 동탄 물류센터', '08.24–08.26', '높음', '진행중', '75%'],
  [1, '평택 자재 반입 검수', '현장운영 / 검수', '정하늘', '평택 반도체 지원동', '08.26–08.26', '높음', '진행중', '45%'],
  [2, '시청사 증축 실시설계 검토', '설계 / 도면검토', '이서연', '화성시청 별관 증축', '08.19–08.25', '긴급', '검토중', '88%'],
  [2, '인허가 보완 도서 작성', '인허가 / 문서', '윤지수', '용인 플랫폼시티', '08.23–08.29', '보통', '진행중', '54%'],
  [3, '8월 자금집행 보고서', '경영지원 / 보고', '한민재', '—', '08.22–08.27', '보통', '진행중', '62%'],
  [3, 'FMS 운영 프로세스 정리', '사업관리 / 기획', '오수빈', '—', '08.22–09.04', '보통', '예정', '38%'],
] as const;

const siteRows = [
  [1, '화성 동탄 물류센터', '경기 화성시 동탄산단로 82', '동탄로지스', '김도윤', '시공·안전점검', '08.26 09:00', '진행중', '68%'],
  [1, '평택 반도체 지원동', '경기 평택시 고덕중앙로 120', '평택테크', '강민호', '자재검수', '08.26 10:00', '진행중', '42%'],
  [2, '화성시청 별관 증축', '경기 화성시 남양읍 시청로 159', '화성시청', '이서연', '설계협의', '08.26 13:00', '예정', '24%'],
  [2, '용인 플랫폼시티 오피스', '경기 용인시 기흥구 플랫폼로 31', '세움디벨롭', '윤지수', '인허가 협의', '08.27 10:00', '예정', '12%'],
] as const;

const employeeRows = [
  [1, '김도윤', '현장운영팀', '차장', '삼정건설이엔지', '현장업무', 'MANAGER'], [1, '정하늘', '안전관리팀', '대리', '삼정건설이엔지', '외근/출장', 'EMPLOYEE'],
  [1, '강민호', '공사관리팀', '과장', '삼정건설이엔지', '대기중', 'EMPLOYEE'], [2, '이서연', '건축설계팀', '책임', '삼정이엔씨건축사사무소', '업무수행중', 'MANAGER'],
  [2, '최유진', '건축설계팀', '대리', '삼정이엔씨건축사사무소', '회의/교육', 'EMPLOYEE'], [2, '윤지수', '인허가팀', '과장', '삼정이엔씨건축사사무소', '근무중', 'EMPLOYEE'],
  [3, '박준호', '공무팀', '과장', '삼정이엔엠', '휴가/휴무', 'EMPLOYEE'], [3, '한민재', '경영지원팀', '대리', '삼정이엔엠', '근무중', 'ADMIN'], [3, '오수빈', '사업관리팀', '주임', '삼정이엔엠', '업무수행중', 'EMPLOYEE'],
] as const;

export function ModulePage({ kind }: { kind: ModuleKind }) {
  const params = useSearchParams();
  const company = params.get('company') ? Number(params.get('company')) : null;
  const [query, setQuery] = useState('');
  const matches = (values: readonly unknown[]) => values.join(' ').toLowerCase().includes(query.toLowerCase());
  const filteredTasks = useMemo(() => taskRows.filter((row) => (!company || row[0] === company) && matches(row)), [company, query]);
  const filteredSites = useMemo(() => siteRows.filter((row) => (!company || row[0] === company) && matches(row)), [company, query]);
  const filteredEmployees = useMemo(() => employeeRows.filter((row) => (!company || row[0] === company) && matches(row)), [company, query]);

  if (kind === 'schedule') return <ScheduleModule />;
  if (kind === 'admin') return <AdminModule />;

  const config = kind === 'tasks'
    ? { button: '+ 업무 생성', placeholder: '업무명, 담당자, 현장 검색', filters: ['전체', '예정', '진행중', '검토중', '완료'] }
    : kind === 'sites'
      ? { button: '+ 현장 등록', placeholder: '현장명, 주소, 고객사 검색', filters: ['전체', '예정', '진행중', '완료', '보류'] }
      : { button: '+ 직원 등록', placeholder: '직원명, 부서, 직급 검색', filters: ['전체', '근무중', '현장업무', '대기중', '휴가/휴무'] };

  return <section className="module-page">
    <div className="module-toolbar"><div className="module-search"><span>⌕</span><input onChange={(event) => setQuery(event.target.value)} placeholder={config.placeholder} value={query} /></div><div className="module-actions"><button className="export-button" type="button">내보내기</button><button className="create-button" type="button">{config.button}</button></div></div>
    <div className="module-filterbar">{config.filters.map((filter, index) => <button className={index === 0 ? 'active' : ''} key={filter} type="button">{filter}<span>{index === 0 ? kind === 'tasks' ? filteredTasks.length : kind === 'sites' ? filteredSites.length : filteredEmployees.length : ''}</span></button>)}</div>
    {kind === 'tasks' && <section className="module-table-card"><div className="module-table task-module-table"><div className="module-th"><span>업무명</span><span>분류 / 유형</span><span>담당자</span><span>현장</span><span>기간</span><span>중요도</span><span>상태</span><span>진행률</span></div>{filteredTasks.map((row) => <div className="module-tr" key={row[1]}><span><b>{row[1]}</b><small>업무지시 확인</small></span><span>{row[2]}</span><span>{row[3]}</span><span>{row[4]}</span><span>{row[5]}</span><span><i className={`priority priority-${row[6]}`}>{row[6]}</i></span><span><i className="task-state">{row[7]}</i></span><span><b>{row[8]}</b><i className="mini-progress"><em style={{ width: row[8] }} /></i></span></div>)}</div></section>}
    {kind === 'sites' && <section className="module-site-grid">{filteredSites.map((row) => <article key={row[1]}><div className="site-card-head"><span className={`site-state ${row[7]}`}>{row[7]}</span><button type="button">⋯</button></div><h2>{row[1]}</h2><p>{row[2]}</p><dl><div><dt>고객사</dt><dd>{row[3]}</dd></div><div><dt>담당자</dt><dd>{row[4]}</dd></div><div><dt>업무종류</dt><dd>{row[5]}</dd></div><div><dt>방문일정</dt><dd>{row[6]}</dd></div></dl><div className="site-progress"><span><b>전체 진행률</b><em>{row[8]}</em></span><i><b style={{ width: row[8] }} /></i></div><footer><button type="button">관련 업무</button><button type="button">현장 상세 →</button></footer></article>)}</section>}
    {kind === 'employees' && <section className="module-table-card"><div className="employee-directory-table"><div className="module-th"><span>직원</span><span>부서</span><span>직급</span><span>소속 법인</span><span>현재상태</span><span>권한</span><span /></div>{filteredEmployees.map((row) => <div className="module-tr" key={row[1]}><span className="directory-person"><i>{String(row[1]).slice(0, 2)}</i><b>{row[1]}</b></span><span>{row[2]}</span><span>{row[3]}</span><span>{row[4]}</span><span><i className={`op-status status-${String(row[5]).replaceAll('/', '-')}`}>{row[5]}</i></span><span><i className="access-role">{row[6]}</i></span><span><button type="button">상세</button></span></div>)}</div></section>}
  </section>;
}

function ScheduleModule() {
  const hours = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
  return <section className="schedule-module"><div className="module-toolbar"><div className="schedule-nav"><button type="button">‹</button><strong>2026년 8월 26일</strong><button type="button">›</button><button className="today" type="button">오늘</button></div><button className="create-button" type="button">+ 일정 등록</button></div><div className="schedule-layout"><aside><h3>일정 구분</h3>{[['현장', '#2777a6'], ['업무', '#6f5d9b'], ['회의', '#c17b25'], ['외근', '#248268'], ['휴가', '#b84c5f']].map(([name, color]) => <label key={name}><input defaultChecked type="checkbox" /><i style={{ background: color }} />{name}</label>)}<h3>법인</h3><label><input defaultChecked type="checkbox" />전체 법인</label></aside><section className="day-timeline"><header><span>시간</span><div><b>오늘 일정</b><small>8월 26일 수요일</small></div></header>{hours.map((hour, index) => <div className="timeline-row" key={hour}><time>{hour}</time><div>{index === 0 && <article className="timeline-event meeting" style={{ width: '25%' }}><b>운영회의</b><span>회의실 A · 한민재 외 4명</span></article>}{index === 1 && <article className="timeline-event site" style={{ width: '45%' }}><b>평택 자재검수</b><span>정하늘 · 평택 반도체 지원동</span></article>}{index === 3 && <article className="timeline-event work" style={{ width: '52%' }}><b>실시설계 검토</b><span>이서연 · 화성시청 별관 증축</span></article>}{index === 5 && <article className="timeline-event outside" style={{ width: '34%' }}><b>신규 고객사 미팅</b><span>서지훈 · 판교</span></article>}</div></div>)}</section></div></section>;
}

function AdminModule() {
  return <section className="admin-module"><div className="admin-summary"><article><span>승인 대기 휴가</span><strong>3</strong><small>오늘 처리 필요</small></article><article><span>신규 가입 직원</span><strong>2</strong><small>소속·권한 지정</small></article><article><span>미출근 확인</span><strong>1</strong><small>근태 확인 필요</small></article></div><div className="admin-grid"><section className="module-table-card"><div className="data-panel-head"><div><h2>휴가 승인 대기</h2><p>직원 신청 내역을 승인하거나 반려합니다.</p></div></div>{[['정하늘', '오전반차', '08.28', '4시간'], ['최유진', '연차', '09.02', '1일'], ['오수빈', '시간차', '08.27', '2시간']].map((row) => <article className="approval-row" key={row[0]}><i>{row[0].slice(0,2)}</i><div><b>{row[0]}</b><span>{row[1]} · {row[2]} · {row[3]}</span></div><button type="button">반려</button><button className="approve" type="button">승인</button></article>)}</section><section className="module-table-card"><div className="data-panel-head"><div><h2>권한 구조</h2><p>직원 역할별 사용 범위입니다.</p></div></div>{[['ADMIN', '전체 직원·업무·현장·설정 관리'], ['MANAGER', '팀원 조회 및 업무 배정'], ['EMPLOYEE', '본인 정보·업무·근태 사용']].map((row) => <article className="role-row" key={row[0]}><i>{row[0].slice(0,1)}</i><div><b>{row[0]}</b><span>{row[1]}</span></div><button type="button">권한 관리</button></article>)}</section></div></section>;
}
