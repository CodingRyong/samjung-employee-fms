export type MutationRequestIssue = { status: 403 | 415; error: string };

type MutationRequestOptions = {
  requireJson?: boolean;
  production?: boolean;
};

export function validateMutationRequest(
  request: Request,
  { requireJson = true, production = process.env.NODE_ENV === 'production' }: MutationRequestOptions = {},
): MutationRequestIssue | null {
  const requestOrigin = new URL(request.url).origin;
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');

  if (fetchSite && fetchSite !== 'same-origin') {
    return { status: 403, error: '허용되지 않은 요청입니다. 화면을 새로고침한 뒤 다시 시도해 주세요.' };
  }
  if (origin && origin !== requestOrigin) {
    return { status: 403, error: '허용되지 않은 요청 출처입니다.' };
  }
  if (production && !origin) {
    return { status: 403, error: '요청 출처를 확인할 수 없습니다.' };
  }
  if (requireJson && !request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return { status: 415, error: 'JSON 형식의 요청만 처리할 수 있습니다.' };
  }
  return null;
}
