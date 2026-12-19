import type { KuboProject } from '../schema/kuboSchema';
import { arrayBufferToDataUrl, loadModelBinary } from '../models/customModelStorage';
import { loadMediaDataUrl } from '../models/mediaStorage';

const MAX_EMBED_MODEL_BYTES = 3 * 1024 * 1024;

/**
 * Hydrates a KuboProject with portable binary/image Data URLs from IndexedDB
 * (custom 3D models <= 3MB, floor blueprint underlays, and site pin photos)
 * so exported `.kubo.json` files work seamlessly on any device or browser.
 */
export async function hydrateProjectForExport(project: KuboProject): Promise<KuboProject> {
  const customModels = project.customModels
    ? await Promise.all(
        project.customModels.map(async (asset) => {
          if (asset.dataUrl || asset.fileSizeBytes > MAX_EMBED_MODEL_BYTES) return asset;
          const buf = await loadModelBinary(asset.id);
          if (!buf) return asset;
          return { ...asset, dataUrl: arrayBufferToDataUrl(buf) };
        })
      )
    : undefined;

  const floorsWithMedia = await Promise.all(
    project.floors.map(async (fl) => {
      const underlay =
        fl.underlay && !fl.underlay.dataUrl
          ? { ...fl.underlay, dataUrl: (await loadMediaDataUrl(fl.underlay.id)) ?? undefined }
          : fl.underlay;

      const pins = await Promise.all(
        (fl.pins ?? []).map(async (pin) => {
          if (!pin.photos || pin.photos.length === 0) return pin;
          const photos = await Promise.all(
            pin.photos.map(async (ph) => {
              if (ph.dataUrl) return ph;
              const dataUrl = await loadMediaDataUrl(ph.id);
              return dataUrl ? { ...ph, dataUrl } : ph;
            })
          );
          return { ...pin, photos };
        })
      );

      return { ...fl, underlay, pins };
    })
  );

  let siteWithMedia = project.site;
  if (siteWithMedia) {
    const siteUnderlay =
      siteWithMedia.underlay && !siteWithMedia.underlay.dataUrl
        ? {
            ...siteWithMedia.underlay,
            dataUrl: (await loadMediaDataUrl(siteWithMedia.underlay.id)) ?? undefined,
          }
        : siteWithMedia.underlay;
    siteWithMedia = { ...siteWithMedia, underlay: siteUnderlay };
  }

  return {
    ...project,
    floors: floorsWithMedia,
    ...(siteWithMedia ? { site: siteWithMedia } : {}),
    ...(customModels ? { customModels } : {}),
  };
}
