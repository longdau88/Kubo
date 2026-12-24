import type { KuboProject } from '../schema/kuboSchema';

export interface LocalCloudDraft {
  cloudId: string;
  baseVersion: number;
  projectName: string;
  savedAt: string;
  project: KuboProject;
}

const CLOUD_DRAFTS_STORAGE_KEY = 'kubo_cloud_drafts_v1';

export function loadAllCloudDrafts(): Record<string, LocalCloudDraft> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CLOUD_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalCloudDraft>;
    if (!parsed || typeof parsed !== 'object') return {};
    const valid: Record<string, LocalCloudDraft> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (
        val &&
        typeof val.cloudId === 'string' &&
        typeof val.savedAt === 'string' &&
        val.project &&
        Array.isArray(val.project.floors)
      ) {
        valid[key] = val;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

export function getCloudDraft(cloudId: string): LocalCloudDraft | null {
  const all = loadAllCloudDrafts();
  return all[cloudId] ?? null;
}

function writeAllCloudDrafts(map: Record<string, LocalCloudDraft>): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(CLOUD_DRAFTS_STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function saveCloudDraft(draft: LocalCloudDraft): boolean {
  const all = loadAllCloudDrafts();
  const next: Record<string, LocalCloudDraft> = {
    ...all,
    [draft.cloudId]: draft,
  };
  if (writeAllCloudDrafts(next)) return true;

  // Fallback on localStorage quota pressure: drop heavy DXF background lines from the draft
  if (draft.project.site?.dxfLines && draft.project.site.dxfLines.length > 0) {
    const trimmed: LocalCloudDraft = {
      ...draft,
      project: {
        ...draft.project,
        site: { ...draft.project.site, dxfLines: [] },
      },
    };
    if (writeAllCloudDrafts({ ...all, [draft.cloudId]: trimmed })) return true;
  }

  // Last resort: keep only the active draft to avoid losing current edits
  return writeAllCloudDrafts({ [draft.cloudId]: draft });
}

export function removeCloudDraft(cloudId: string): Record<string, LocalCloudDraft> {
  const all = loadAllCloudDrafts();
  if (!(cloudId in all)) return all;
  const next = { ...all };
  delete next[cloudId];
  writeAllCloudDrafts(next);
  return next;
}
