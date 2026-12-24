import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'kubo_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /loading chunk [\w-]+ failed/i,
  /chunkloaderror/i,
  /expected a javascript-or-wasm module script/i,
  /mime type of ["']?text\/html["']?/i,
];

function extractErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  if (error && typeof error === 'object') {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === 'string') return maybeMessage;
  }
  return '';
}

export function isChunkLoadError(error: unknown): boolean {
  const message = extractErrorMessage(error);
  if (!message) return false;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export interface ChunkRecoveryOptions {
  beforeReload?: () => void;
  reload?: () => void;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: number;
  force?: boolean;
}

function getDefaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage;
    }
  } catch {
    // Ignore storage access errors in private/restricted browser contexts
  }
  return null;
}

/**
 * Attempts a single guarded reload when a stale deployment chunk fails to load.
 * Returns true if a reload was initiated; false if not a chunk error or cooldown is active.
 */
export function tryRecoverFromChunkError(
  error: unknown,
  options: ChunkRecoveryOptions = {}
): boolean {
  const { beforeReload, reload, now = Date.now(), force = false } = options;
  if (!force && !isChunkLoadError(error)) {
    return false;
  }

  const storage = options.storage !== undefined ? options.storage : getDefaultStorage();
  try {
    const rawLastReload = storage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastReloadAt = rawLastReload ? Number(rawLastReload) : 0;
    if (Number.isFinite(lastReloadAt) && lastReloadAt > 0 && now - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    storage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Proceed even if sessionStorage is unavailable; caller only triggers once per failure
  }

  try {
    beforeReload?.();
  } catch {
    // Never block reload if persistence throws
  }

  if (reload) {
    reload();
    return true;
  }

  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
    return true;
  }

  return false;
}

export function lazyWithChunkRecovery<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  beforeReload?: () => void
): LazyExoticComponent<T> {
  return lazy(() =>
    importer().catch((error: unknown) => {
      const reloaded = tryRecoverFromChunkError(error, { beforeReload });
      if (reloaded) {
        // Keep Suspense mounted while the browser reloads into the latest deployment
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    })
  );
}

interface VitePreloadErrorEvent extends Event {
  payload?: unknown;
}

export function installVitePreloadErrorHandler(
  beforeReload?: () => void,
  reload?: () => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const handler = (event: Event) => {
    const preloadEvent = event as VitePreloadErrorEvent;
    const recovered = tryRecoverFromChunkError(preloadEvent.payload, {
      beforeReload,
      reload,
      force: true,
    });
    if (recovered) {
      preloadEvent.preventDefault();
    }
  };

  window.addEventListener('vite:preloadError', handler);
  return () => {
    window.removeEventListener('vite:preloadError', handler);
  };
}
