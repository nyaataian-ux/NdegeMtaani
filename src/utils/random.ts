export type RandomFloatFn = () => number;

/**
 * Cryptographically strong uniform float in [0, 1) when Web Crypto is available.
 * Accepts an optional injected PRNG in unit tests for deterministic behavior.
 */
export function secureRandomFloat(randomFn?: RandomFloatFn): number {
  if (randomFn) {
    const val = randomFn();
    if (!Number.isFinite(val) || val < 0 || val >= 1) {
      return Math.min(0.999999999, Math.max(0, Math.abs(val % 1)));
    }
    return val;
  }

  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buffer = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buffer);
    return buffer[0] / 4294967296;
  }

  return Math.random();
}

export function createUniqueId(prefix: string): string {
  const rand = Math.floor(secureRandomFloat() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
  const timePart = Date.now().toString(36);
  return `${prefix}_${timePart}_${rand}`;
}
