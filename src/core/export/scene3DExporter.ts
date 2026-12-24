import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';

function triggerBinaryDownload(buffer: ArrayBuffer | Uint8Array, filename: string, mime: string) {
  let arrayBuf: ArrayBuffer;
  if (buffer instanceof Uint8Array) {
    arrayBuf = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(arrayBuf).set(buffer);
  } else {
    arrayBuf = buffer;
  }
  const blob = new Blob([arrayBuf], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports a Three.js Object3D (worldGroup / siteGroup) to binary .GLB.
 */
export async function exportObject3DToGlb(
  root: THREE.Object3D,
  filename: string
): Promise<void> {
  const exporter = new GLTFExporter();
  const glbBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      root,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          const json = JSON.stringify(result);
          resolve(new TextEncoder().encode(json).buffer);
        }
      },
      (err) => reject(err instanceof Error ? err : new Error('Không thể xuất file GLB.')),
      { binary: true, onlyVisible: true }
    );
  });
  triggerBinaryDownload(
    glbBuffer,
    filename.endsWith('.glb') ? filename : `${filename}.glb`,
    'model/gltf-binary'
  );
}

/**
 * Exports a Three.js Object3D to Apple AR Quick Look .USDZ.
 */
export async function exportObject3DToUsdz(
  root: THREE.Object3D,
  filename: string
): Promise<void> {
  const exporter = new USDZExporter();
  const usdzBytes = await exporter.parseAsync(root);
  triggerBinaryDownload(
    usdzBytes,
    filename.endsWith('.usdz') ? filename : `${filename}.usdz`,
    'model/vnd.usdz+zip'
  );
}

/**
 * Global active 3D scene registry so TopBar / Engineering Suite can export the live 3D model
 * or capture a 3D snapshot for the Branded PDF Technical Dossier.
 */
interface Active3DRegistryEntry {
  getWorldGroup: () => THREE.Object3D | null;
  captureSnapshotDataUrl: () => string | null;
}

const active3DRegistry: Partial<Record<'building' | 'site', Active3DRegistryEntry>> = {};

export function registerActive3DViewport(
  scope: 'building' | 'site',
  entry: Active3DRegistryEntry | null
): void {
  if (entry) active3DRegistry[scope] = entry;
  else delete active3DRegistry[scope];
}

export function getActive3DViewport(scope: 'building' | 'site'): Active3DRegistryEntry | null {
  return active3DRegistry[scope] ?? null;
}
