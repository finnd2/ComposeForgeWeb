/**
 * Deterministic test environment for ComposeForge.
 *
 * The document model uses `crypto.getRandomValues` to mint element ids. Real randomness makes
 * golden-file snapshots of the Kotlin exporter unstable, so tests run with a seeded generator.
 * Production behaviour is untouched — this file is only loaded through vite.config.ts (test block).
 */
import { beforeEach } from 'vitest';

function makeSeededFill(seed: number) {
  let state = seed >>> 0;
  return (target: Uint8Array): void => {
    for (let i = 0; i < target.length; i += 1) {
      // xorshift32: cheap, deterministic, plenty for id generation.
      state ^= state << 13;
      state >>>= 0;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      target[i] = (state + i * 31) & 0xff;
    }
  };
}

const DEFAULT_SEED = 0x0cf0cfe1;
let fillBytes = makeSeededFill(DEFAULT_SEED);

/** Resets the id sequence so every test starts from the same id space. */
export function resetDeterministicIds(seed: number = DEFAULT_SEED): void {
  fillBytes = makeSeededFill(seed);
}

const cryptoHost = globalThis as unknown as { crypto?: Crypto };
if (!cryptoHost.crypto) {
  // Only the random-value surface is needed by the core.
  (cryptoHost as { crypto: unknown }).crypto = {};
}

Object.defineProperty(cryptoHost.crypto as object, 'getRandomValues', {
  configurable: true,
  writable: true,
  value: <T extends ArrayBufferView | null>(array: T): T => {
    if (array && 'byteLength' in array) {
      fillBytes(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    }
    return array;
  },
});

beforeEach(() => {
  resetDeterministicIds();
});
