import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../schema/kuboSchema';
import {
  getCloudDraft,
  loadAllCloudDrafts,
  removeCloudDraft,
  saveCloudDraft,
} from '../models/localDraftStorage';
import { flushWorkspaceSessionNow, useKuboStore } from '../../store/useKuboStore';
import { useAuthStore } from '../../store/useAuthStore';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

describe('Automatic Local Draft & Crash-Safe Persistence', () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    const project = createEmptyProject();
    project.name = 'Dự án thử nghiệm';
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    useAuthStore.setState({
      user: null,
      accessToken: null,
      activeCloudBinding: null,
      cloudDrafts: {},
      cloudProjects: [],
    });
    useKuboStore.setState({
      project,
      savedProjects: [],
      isDirty: false,
      lastSavedAt: null,
      localAutoSavedAt: null,
    });
  });

  it('auto-saves edits on local projects into savedProjects and workspace session', () => {
    const store = useKuboStore.getState();
    store.updateProjectMeta({ name: 'Nhà phố Q7 - Bản sửa 1' });
    store.addWall({ x: 0, y: 0 }, { x: 4, y: 0 });

    expect(useKuboStore.getState().isDirty).toBe(true);
    expect(flushWorkspaceSessionNow()).toBe(true);

    const after = useKuboStore.getState();
    expect(after.localAutoSavedAt).toBeTruthy();
    expect(after.savedProjects.length).toBe(1);
    expect(after.savedProjects[0].name).toBe('Nhà phố Q7 - Bản sửa 1');
    expect(after.savedProjects[0].wallCount).toBe(1);

    const rawSession = localStorage.getItem('kubo_workspace_session_v1');
    expect(rawSession).toBeTruthy();
    const parsedSession = JSON.parse(rawSession!) as { project: { name: string } };
    expect(parsedSession.project.name).toBe('Nhà phố Q7 - Bản sửa 1');
  });

  it('auto-saves edits on a Cloud-bound project into a per-project local draft and restores it until synced or discarded', async () => {
    const cloudId = '11111111-2222-4333-8444-555555555555';
    useAuthStore.setState({
      activeCloudBinding: {
        cloudId,
        version: 2,
        myRole: 'editor',
        projectName: 'Phòng Server BCHH',
      },
    });

    useKuboStore.getState().updateProjectMeta({ name: 'Phòng Server BCHH (Đã sửa offline)' });
    useKuboStore.getState().addWall({ x: 0, y: 0 }, { x: 5, y: 0 });
    flushWorkspaceSessionNow();

    const draft = getCloudDraft(cloudId);
    expect(draft).not.toBeNull();
    expect(draft?.project.name).toBe('Phòng Server BCHH (Đã sửa offline)');
    expect(draft?.project.floors[0].walls.length).toBe(1);
    expect(useAuthStore.getState().cloudDrafts[cloudId]).toBeDefined();
    // Should NOT duplicate Cloud project into local savedProjects
    expect(useKuboStore.getState().savedProjects.length).toBe(0);

    // Switch to another blank project, then re-open the Cloud project -> must restore latest local draft even offline!
    useAuthStore.getState().clearActiveCloudBinding();
    useKuboStore.getState().createBlankProject({
      name: 'Dự án khác',
      clientName: 'B',
      address: 'HN',
      ceilingHeight: 3,
    });
    expect(useKuboStore.getState().project.name).toBe('Dự án khác');

    await useAuthStore.getState().openCloudProject(cloudId);
    expect(useKuboStore.getState().project.name).toBe('Phòng Server BCHH (Đã sửa offline)');
    expect(useKuboStore.getState().project.floors[0].walls.length).toBe(1);
    expect(useKuboStore.getState().isDirty).toBe(true);
    expect(useAuthStore.getState().activeCloudBinding?.cloudId).toBe(cloudId);

    // Discarding or syncing clears the draft cleanly
    useAuthStore.getState().discardCloudDraft(cloudId);
    expect(getCloudDraft(cloudId)).toBeNull();
    expect(Object.keys(loadAllCloudDrafts())).toHaveLength(0);
  });

  it('supports direct save/remove operations on cloud draft storage', () => {
    const project = createEmptyProject();
    project.name = 'Draft Test';
    const ok = saveCloudDraft({
      cloudId: 'abc',
      baseVersion: 1,
      projectName: 'Draft Test',
      savedAt: new Date().toISOString(),
      project,
    });
    expect(ok).toBe(true);
    expect(getCloudDraft('abc')?.projectName).toBe('Draft Test');
    removeCloudDraft('abc');
    expect(getCloudDraft('abc')).toBeNull();
  });
});
