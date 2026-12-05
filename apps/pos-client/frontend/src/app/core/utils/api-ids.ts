/** IDs from the API may be numeric (legacy) or string (UUID / bigint-as-string). */
export type ApiEntityId = string | number;

export function toApiPathId(id: ApiEntityId | null | undefined): string {
  if (id === null || id === undefined || id === '') {
    return '';
  }
  return String(id);
}

export function sameEntityId(
  a: ApiEntityId | null | undefined,
  b: ApiEntityId | null | undefined
): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    return false;
  }
  return String(a) === String(b);
}

/** Preserve numeric IDs when the server sent numbers; otherwise keep strings. */
export function coerceEntityId(
  raw: unknown,
  fallback?: ApiEntityId | null
): ApiEntityId | null {
  if (raw === null || raw === undefined || raw === '') {
    return fallback ?? null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') {
      return fallback ?? null;
    }
    return trimmed;
  }
  return fallback ?? null;
}