const VIEWER_STORAGE_PREFIX = 'webshell.viewer.v1';

function createUuidFromBytes(bytes: Uint8Array): string {
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32)
  ].join('-');
}

function createRandomClientId(): string {
  const browserCrypto = globalThis.crypto;

  if (browserCrypto?.randomUUID) {
    return browserCrypto.randomUUID();
  }

  if (browserCrypto?.getRandomValues) {
    return createUuidFromBytes(browserCrypto.getRandomValues(new Uint8Array(16)));
  }

  const timestamp = Date.now().toString(36);
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `viewer-${timestamp}-${randomPart}`;
}

export function createClientId(scope?: string): string {
  if (scope) {
    try {
      const storageKey = `${VIEWER_STORAGE_PREFIX}.${scope}`;
      const existing = globalThis.sessionStorage?.getItem(storageKey);
      if (existing) {
        return existing;
      }

      const nextId = createRandomClientId();
      globalThis.sessionStorage?.setItem(storageKey, nextId);
      return nextId;
    } catch {
      // Storage can be unavailable in private contexts; fall back to ephemeral ids.
    }
  }

  return createRandomClientId();
}
