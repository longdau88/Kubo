import { describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  installVitePreloadErrorHandler,
  isChunkLoadError,
  tryRecoverFromChunkError,
} from '../runtime/chunkRecovery';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('chunkRecovery', () => {
  it('detects dynamic import and MIME mismatch chunk errors across browsers', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://kubo-phi-roan.vercel.app/assets/ProjectManagerModal-PGTpdHYQ.js'
        )
      )
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/index.css'))).toBe(true);
    expect(
      isChunkLoadError(
        'Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".'
      )
    ).toBe(true);

    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('flushes state and reloads once, then respects the cooldown window to avoid reload loops', () => {
    const storage = createMemoryStorage();
    const beforeReload = vi.fn();
    const reload = vi.fn();
    const err = new TypeError(
      'Failed to fetch dynamically imported module: https://kubo-phi-roan.vercel.app/assets/ProjectManagerModal-PGTpdHYQ.js'
    );

    const first = tryRecoverFromChunkError(err, {
      beforeReload,
      reload,
      storage,
      now: 100_000,
    });
    expect(first).toBe(true);
    expect(beforeReload).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);

    // Immediate retry within cooldown should not reload again
    const second = tryRecoverFromChunkError(err, {
      beforeReload,
      reload,
      storage,
      now: 100_000 + CHUNK_RELOAD_COOLDOWN_MS - 1_000,
    });
    expect(second).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // After cooldown expires, recovery is allowed again
    const third = tryRecoverFromChunkError(err, {
      beforeReload,
      reload,
      storage,
      now: 100_000 + CHUNK_RELOAD_COOLDOWN_MS + 1,
    });
    expect(third).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('ignores non-chunk errors unless forced', () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();
    const result = tryRecoverFromChunkError(new Error('Random runtime error'), {
      reload,
      storage,
      now: 50_000,
    });
    expect(result).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('installs and cleans up vite:preloadError listener safely in non-DOM environments', () => {
    const cleanup = installVitePreloadErrorHandler();
    expect(typeof cleanup).toBe('function');
    cleanup();
  });
});
