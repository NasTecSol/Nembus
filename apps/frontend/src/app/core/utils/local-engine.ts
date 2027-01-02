/**
 * True when `url` points at a local-engine loopback origin
 * (127.0.0.1 / localhost / ::1). `/api/mobile/*` routes only exist on the
 * on-device mobile-engine and must never be sent to the cloud server.
 */
export function isLoopbackBase(url: string | null | undefined): boolean {
  const raw = (url || '').trim();
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
  } catch {
    return false;
  }
}

/** True for request paths served only by the local mobile-engine. */
export function isMobileEnginePath(path: string): boolean {
  return /^\/api\/mobile(\/|\?|$)/i.test(path);
}
