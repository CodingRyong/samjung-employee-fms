type OperationalFields = Record<string, string | number | boolean | null | undefined>;

const sensitiveField = /password|hash|secret|cookie|token|authorization|payload|body|login|email|phone|address/i;

function safeFields(fields: OperationalFields) {
  return Object.fromEntries(Object.entries(fields).filter(([key, value]) =>
    !sensitiveField.test(key) && ['string', 'number', 'boolean'].includes(typeof value)));
}

export function operationalLog(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: OperationalFields = {},
) {
  const entry = JSON.stringify({
    service: 'samjung-fms',
    event,
    at: new Date().toISOString(),
    ...safeFields(fields),
  });
  if (level === 'error') console.error(entry);
  else if (level === 'warn') console.warn(entry);
  else console.info(entry);
}

export function safeErrorType(error: unknown) {
  if (error instanceof Error && /^[A-Za-z][A-Za-z0-9_.-]{0,60}$/.test(error.name)) return error.name;
  return 'UnknownError';
}

