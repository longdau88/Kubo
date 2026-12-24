import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { loadEnv } from '../config/env.js';
import { createDatabaseClient, type DbClient } from '../db/database.js';
import { runMigrationsAndSeed } from '../db/migrations.js';
import { createApp } from '../app.js';
import { normalizeVercelApiUrl } from '../../../api/v1.js';

const SAMPLE_PAYLOAD = {
  schemaVersion: '1.0.0',
  id: 'proj-test-bchh',
  name: 'Phòng Máy Chủ Sở Chỉ Huy — BCHH (PA1)',
  floors: [
    {
      id: 'floor-1',
      name: 'Tầng 1',
      walls: [{ id: 'w1', start: { x: 0, y: 0 }, end: { x: 3.35, y: 0 } }],
      pins: [],
    },
  ],
  electrical: {
    panelCode: 'TĐ. PP (PMC-TD)',
    steps: [{ id: 'b1', code: 'B1', title: 'Kiểm tra mặt bằng', status: 'pending' }],
    checks: [{ id: 'c1', index: 1, item: 'Tiếp địa', measuredValue: '', result: 'pending' }],
    issues: [{ id: 'i1', index: 1, title: 'Chốt layout', status: 'open' }],
  },
};

describe('Kubo Backend API — Auth, RBAC, Projects, Revisions & Share Links', () => {
  let db: DbClient;
  let app: Express;

  let adminToken = '';
  let editorToken = '';
  let inspectorToken = '';
  let viewerToken = '';
  let outsiderToken = '';
  let projectId = '';

  beforeAll(async () => {
    const cfg = loadEnv({
      NODE_ENV: 'test',
      DATABASE_URL: ':memory:',
      ADMIN_EMAIL: 'admin@kubo.vn',
      ADMIN_PASSWORD: 'TestPassword123',
    });
    db = createDatabaseClient(cfg.DATABASE_URL);
    await runMigrationsAndSeed(db, cfg);
    app = createApp(db, cfg);
  });

  afterAll(async () => {
    await db.close();
  });

  it('serves standardized JSON healthcheck and normalizes Vercel catch-all rewrite URLs', async () => {
    expect(normalizeVercelApiUrl('/api/v1?__kubo_path=auth/login')).toBe('/api/v1/auth/login');
    expect(normalizeVercelApiUrl('/api/v1?__kubo_path=share/tok123&pin=2468')).toBe(
      '/api/v1/share/tok123?pin=2468'
    );
    expect(normalizeVercelApiUrl('/api/v1/projects?trash=true')).toBe('/api/v1/projects?trash=true');

    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data.service).toBe('kubo-backend');
  });

  it('authenticates seeded admin, rotates refresh token via cookie, and lets admin create organization users', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@kubo.vn', password: 'TestPassword123' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.status).toBe('success');
    expect(loginRes.body.data.user.systemRole).toBe('org_admin');
    adminToken = loginRes.body.data.accessToken;

    const cookies = loginRes.headers['set-cookie'];
    expect(cookies).toBeDefined();

    // Refresh token rotation works cleanly
    const refreshRes = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookies);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();
    adminToken = refreshRes.body.data.accessToken;

    // Create 4 team accounts with distinct project roles later
    for (const u of [
      { email: 'editor@kubo.vn', fullName: 'Kỹ sư Thiết kế', password: 'Password123' },
      { email: 'inspector@kubo.vn', fullName: 'Giám sát Hiện trường', password: 'Password123' },
      { email: 'viewer@kubo.vn', fullName: 'Chủ đầu tư (Chỉ xem)', password: 'Password123' },
      { email: 'outsider@kubo.vn', fullName: 'Nhân viên ngoài dự án', password: 'Password123' },
    ]) {
      const createRes = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...u, systemRole: 'member' });
      expect(createRes.status).toBe(201);
    }

    const loginAs = async (email: string) => {
      const r = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: 'Password123' });
      expect(r.status).toBe(200);
      return r.body.data.accessToken as string;
    };

    editorToken = await loginAs('editor@kubo.vn');
    inspectorToken = await loginAs('inspector@kubo.vn');
    viewerToken = await loginAs('viewer@kubo.vn');
    outsiderToken = await loginAs('outsider@kubo.vn');

    // Non-admin member cannot create org accounts (403)
    const deniedCreate = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ email: 'hacker@kubo.vn', fullName: 'Blocked', password: 'Password123' });
    expect(deniedCreate.status).toBe(403);
  });

  it('enforces full per-project RBAC matrix (owner, editor, field_inspector, viewer, outsider) and optimistic locking', async () => {
    // 1. Admin creates project (becomes owner)
    const createRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'BCHH-MS01',
        name: 'Phòng Máy Chủ Sở Chỉ Huy — PA1',
        clientName: 'Binh chủng Hóa học',
        address: 'Hà Nội',
        status: 'design',
        payload: SAMPLE_PAYLOAD,
      });
    expect(createRes.status).toBe(201);
    projectId = createRes.body.data.project.id;
    expect(createRes.body.data.project.version).toBe(1);

    // 2. Grant distinct roles to editor, field_inspector, viewer
    for (const m of [
      { email: 'editor@kubo.vn', role: 'editor' },
      { email: 'inspector@kubo.vn', role: 'field_inspector' },
      { email: 'viewer@kubo.vn', role: 'viewer' },
    ]) {
      const grantRes = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(m);
      expect(grantRes.status).toBe(200);
    }

    // 3. Outsider sees 0 projects & gets 403 on direct GET
    const outsiderList = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderList.body.data.projects).toHaveLength(0);

    const outsiderGet = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderGet.status).toBe(403);

    // 4. Viewer can GET, but gets 403 on PUT, field-inspection, DELETE, and member management
    const viewerGet = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerGet.status).toBe(200);
    expect(viewerGet.body.data.project.myRole).toBe('viewer');

    const viewerPut = await request(app)
      .put(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ payload: SAMPLE_PAYLOAD });
    expect(viewerPut.status).toBe(403);

    const viewerInspect = await request(app)
      .patch(`/api/v1/projects/${projectId}/field-inspection`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ pins: [{ id: 'p1', title: 'No permission' }] });
    expect(viewerInspect.status).toBe(403);

    const viewerDel = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerDel.status).toBe(403);

    // 5. Field Inspector CANNOT edit model (PUT -> 403) or DELETE (403), but CAN update pins & B1-B14 checks!
    const inspPut = await request(app)
      .put(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({ payload: SAMPLE_PAYLOAD });
    expect(inspPut.status).toBe(403);

    const inspPatch = await request(app)
      .patch(`/api/v1/projects/${projectId}/field-inspection`)
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({
        expectedVersion: 1,
        floorId: 'floor-1',
        pins: [{ id: 'pin-site-1', title: 'Đã đo tiếp địa 1.8 Ohm' }],
        checks: [{ id: 'c1', index: 1, item: 'Tiếp địa', measuredValue: '1.8 Ohm', result: 'pass' }],
      });
    expect(inspPatch.status).toBe(200);
    expect(inspPatch.body.data.project.version).toBe(2);
    expect(inspPatch.body.data.project.payload.electrical.checks[0].result).toBe('pass');

    // 6. Editor CAN edit model (with matching expectedVersion=2 -> becomes v3), gets 409 on stale version, gets 403 on DELETE & member management
    const stalePut = await request(app)
      .put(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ expectedVersion: 1, payload: SAMPLE_PAYLOAD });
    expect(stalePut.status).toBe(409);

    const editorPut = await request(app)
      .put(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        expectedVersion: 2,
        name: 'Phòng Máy Chủ Sở Chỉ Huy — PA1 (Đã cập nhật)',
        payload: { ...SAMPLE_PAYLOAD, name: 'Phòng Máy Chủ Sở Chỉ Huy — PA1 (Đã cập nhật)' },
      });
    expect(editorPut.status).toBe(200);
    expect(editorPut.body.data.project.version).toBe(3);

    const editorDel = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(editorDel.status).toBe(403);

    const editorGrant = await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ email: 'outsider@kubo.vn', role: 'viewer' });
    expect(editorGrant.status).toBe(403);
  });

  it('supports revision snapshots/restore, PIN-protected read-only share links, soft-delete/restore, and audit logs', async () => {
    // 1. Create revision snapshot & restore
    const revRes = await request(app)
      .post(`/api/v1/projects/${projectId}/revisions`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ label: 'Chốt PA1-v3 trước họp CĐT' });
    expect(revRes.status).toBe(201);
    const revId = revRes.body.data.revision.id;

    const restoreRevRes = await request(app)
      .post(`/api/v1/projects/${projectId}/revisions/${revId}/restore`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(restoreRevRes.status).toBe(200);
    expect(restoreRevRes.body.data.project.version).toBe(4);

    // 2. Owner creates PIN-protected read-only share link
    const shareRes = await request(app)
      .post(`/api/v1/projects/${projectId}/share-links`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ pin: '2468', expiresInDays: 7 });
    expect(shareRes.status).toBe(201);
    const shareToken = shareRes.body.data.shareLink.token;

    const wrongPin = await request(app).get(`/api/v1/share/${shareToken}?pin=0000`);
    expect(wrongPin.status).toBe(403);

    const okShare = await request(app).get(`/api/v1/share/${shareToken}?pin=2468`);
    expect(okShare.status).toBe(200);
    expect(okShare.body.data.project.id).toBe(projectId);

    // 3. Audit log captures full mutation trail
    const logsRes = await request(app)
      .get(`/api/v1/projects/${projectId}/audit-logs`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.logs.length).toBeGreaterThanOrEqual(5);

    // 4. Owner soft-deletes & restores project cleanly
    const delRes = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);

    const hiddenAfterDel = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(hiddenAfterDel.status).toBe(404);

    const restoreRes = await request(app)
      .post(`/api/v1/projects/${projectId}/restore`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(restoreRes.status).toBe(200);

    const visibleAgain = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(visibleAgain.status).toBe(200);
  });

  it('prevents Admin from modifying or removing a Project Owner while allowing Admin to add and manage other members', async () => {
    // 1. Non-admin user (`editor@kubo.vn`) creates their own project -> becomes primary Owner
    const ownProjRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        name: 'Dự án của Kỹ sư Thiết kế',
        clientName: 'Khách hàng A',
        payload: SAMPLE_PAYLOAD,
      });
    expect(ownProjRes.status).toBe(201);
    const ownProjId = ownProjRes.body.data.project.id as string;
    const ownerUserId = ownProjRes.body.data.project.createdBy as string;

    // 2. Admin CAN add another member (`outsider@kubo.vn`) and update/remove that member just like Owner!
    const adminAddMember = await request(app)
      .post(`/api/v1/projects/${ownProjId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'outsider@kubo.vn', role: 'viewer' });
    expect(adminAddMember.status).toBe(200);
    const outsiderRow = adminAddMember.body.data.members.find(
      (m: { email: string }) => m.email === 'outsider@kubo.vn'
    );
    expect(outsiderRow?.role).toBe('viewer');

    const adminUpgradeMember = await request(app)
      .patch(`/api/v1/projects/${ownProjId}/members/${outsiderRow.user_id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'editor' });
    expect(adminUpgradeMember.status).toBe(200);

    const adminRemoveMember = await request(app)
      .delete(`/api/v1/projects/${ownProjId}/members/${outsiderRow.user_id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRemoveMember.status).toBe(200);

    // 3. Admin CANNOT demote or remove the Project Owner (`editor@kubo.vn`) -> 403 Forbidden!
    const adminDemoteOwnerByPatch = await request(app)
      .patch(`/api/v1/projects/${ownProjId}/members/${ownerUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'editor' });
    expect(adminDemoteOwnerByPatch.status).toBe(403);

    const adminDemoteOwnerByUpsert = await request(app)
      .post(`/api/v1/projects/${ownProjId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'editor@kubo.vn', role: 'viewer' });
    expect(adminDemoteOwnerByUpsert.status).toBe(403);

    const adminRemoveOwner = await request(app)
      .delete(`/api/v1/projects/${ownProjId}/members/${ownerUserId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRemoveOwner.status).toBe(403);
  });
});
