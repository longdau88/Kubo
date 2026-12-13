const DB_NAME = 'kubo_media_assets_v1';
const STORE_NAME = 'images';

const memoryImageStore = new Map<string, string>();
const mediaListeners = new Set<() => void>();

export function subscribeMediaUpdated(listener: () => void): () => void {
  mediaListeners.add(listener);
  return () => {
    mediaListeners.delete(listener);
  };
}

function notifyMediaUpdated(): void {
  mediaListeners.forEach((fn) => fn());
}

let cachedMediaDbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedMediaDbPromise) return cachedMediaDbPromise;
  cachedMediaDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          cachedMediaDbPromise = null;
        };
        db.onclose = () => {
          cachedMediaDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedMediaDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        cachedMediaDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedMediaDbPromise = null;
      resolve(null);
    }
  });
  return cachedMediaDbPromise;
}

export async function saveMediaDataUrl(id: string, dataUrl: string): Promise<void> {
  memoryImageStore.set(id, dataUrl);
  notifyMediaUpdated();
  const db = await openMediaDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function getCachedMediaDataUrl(id: string): string | null {
  return memoryImageStore.get(id) ?? null;
}

export async function loadMediaDataUrl(id: string): Promise<string | null> {
  const mem = memoryImageStore.get(id);
  if (mem) return mem;

  const db = await openMediaDB();
  if (!db) return null;
  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        if (typeof req.result === 'string') {
          memoryImageStore.set(id, req.result);
          notifyMediaUpdated();
          resolve(req.result);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteMediaDataUrl(id: string): Promise<void> {
  memoryImageStore.delete(id);
  notifyMediaUpdated();
  const db = await openMediaDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Compresses an uploaded/captured image File into a crisp JPEG/PNG Data URL
 * while returning natural dimensions & aspect ratio for blueprint sizing.
 */
export async function compressImageFile(
  file: File,
  options: { maxEdge?: number; quality?: number; preferPng?: boolean } = {}
): Promise<{ dataUrl: string; naturalWidth: number; naturalHeight: number; aspectRatio: number }> {
  const { maxEdge = 1600, quality = 0.82, preferPng = false } = options;

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { dataUrl: rawDataUrl, naturalWidth: 1000, naturalHeight: 750, aspectRatio: 1000 / 750 };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const nw = img.naturalWidth || 1000;
      const nh = img.naturalHeight || 750;
      const aspectRatio = nw / Math.max(1, nh);

      const scale = Math.min(1, maxEdge / Math.max(nw, nh));
      const targetW = Math.max(1, Math.round(nw * scale));
      const targetH = Math.max(1, Math.round(nh * scale));

      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawDataUrl, naturalWidth: nw, naturalHeight: nh, aspectRatio });
          return;
        }
        const mime = preferPng && file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        if (mime === 'image/jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = canvas.toDataURL(mime, quality);
        resolve({ dataUrl: compressed, naturalWidth: nw, naturalHeight: nh, aspectRatio });
      } catch {
        resolve({ dataUrl: rawDataUrl, naturalWidth: nw, naturalHeight: nh, aspectRatio });
      }
    };
    img.onerror = () => {
      resolve({ dataUrl: rawDataUrl, naturalWidth: 1000, naturalHeight: 750, aspectRatio: 1000 / 750 });
    };
    img.src = rawDataUrl;
  });
}
