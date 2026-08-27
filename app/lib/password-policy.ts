export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_REQUIREMENTS = `${PASSWORD_MIN_LENGTH}자 이상이며 문자와 숫자를 각각 포함해 주세요.`;

export function validateNewPassword(password: string, loginId = ''): string | null {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상 ${PASSWORD_MAX_LENGTH}자 이하로 입력해 주세요.`;
  }
  if (/[\p{Cc}\p{Cf}]/u.test(password)) {
    return '비밀번호에는 제어문자나 보이지 않는 문자를 사용할 수 없습니다.';
  }
  if (!/\p{L}/u.test(password) || !/\p{N}/u.test(password)) {
    return PASSWORD_REQUIREMENTS;
  }
  if (loginId && password.toLocaleLowerCase() === loginId.toLocaleLowerCase()) {
    return '비밀번호는 로그인 아이디와 다르게 입력해 주세요.';
  }
  return null;
}
