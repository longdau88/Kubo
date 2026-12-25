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

    // Silent refresh without cookie returns 200 authenticated:false (zero 401 browser console noise)
    const silentUnauth = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Kubo-Silent-Refresh', '1');
    expect(silentUnauth.status).toBe(200);
    expect(silentUnauth.body.data.authenticated).toBe(false);
    expect(silentUnauth.body.data.accessToken).toBeNull();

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

  it('supports project drawings (as_is / design / as_built) and construction progress tracking with RBAC', async () => {
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    // Editor can upload as_is and design drawings
    const asIsRes = await request(app)
      .post(`/api/v1/projects/${projectId}/drawings`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        kind: 'as_is',
        title: 'Bản vẽ hiện trạng tầng 1',
        description: 'Khảo sát trước thi công',
        fileName: 'hien-trang.png',
        mimeType: 'image/png',
        dataUrl: tinyPngDataUrl,
      });
    expect(asIsRes.status).toBe(201);
    const asIsId = asIsRes.body.data.drawing.id as string;

    const designRes = await request(app)
      .post(`/api/v1/projects/${projectId}/drawings`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        kind: 'design',
        title: 'Bản vẽ thiết kế dự tính PA1',
        modelSnapshot: SAMPLE_PAYLOAD,
      });
    expect(designRes.status).toBe(201);

    // Field inspector cannot upload design drawing, but CAN upload as_built & progress updates
    const inspectorDesignFail = await request(app)
      .post(`/api/v1/projects/${projectId}/drawings`)
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({
        kind: 'design',
        title: 'Không được phép',
        fileName: 'x.png',
        mimeType: 'image/png',
        dataUrl: tinyPngDataUrl,
      });
    expect(inspectorDesignFail.status).toBe(403);

    const inspectorAsBuiltOk = await request(app)
      .post(`/api/v1/projects/${projectId}/drawings`)
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({
        kind: 'as_built',
        title: 'Bản vẽ hoàn công đợt 1',
        fileName: 'hoan-cong.png',
        mimeType: 'image/png',
        dataUrl: tinyPngDataUrl,
      });
    expect(inspectorAsBuiltOk.status).toBe(201);

    // Viewer cannot upload drawings or post progress, but CAN view both
    const viewerProgFail = await request(app)
      .post(`/api/v1/projects/${projectId}/progress`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ title: 'Viewer spam', percent: 50 });
    expect(viewerProgFail.status).toBe(403);

    const progCreate = await request(app)
      .post(`/api/v1/projects/${projectId}/progress`)
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({
        title: 'Thi công xong phần xây trát & đi ống MEP',
        note: 'Đạt tiến độ tuần 1',
        percent: 45,
        workItems: [
          { name: 'Xây trát tường', percent: 80 },
          { name: 'Điện nước MEP', percent: 30 },
        ],
        photos: [tinyPngDataUrl],
        drawingId: asIsId,
      });
    expect(progCreate.status).toBe(201);

    const viewerListDrawings = await request(app)
      .get(`/api/v1/projects/${projectId}/drawings`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerListDrawings.status).toBe(200);
    expect(viewerListDrawings.body.data.drawings.length).toBeGreaterThanOrEqual(3);

    const viewerListProg = await request(app)
      .get(`/api/v1/projects/${projectId}/progress`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerListProg.status).toBe(200);
    expect(viewerListProg.body.data.progressPercent).toBe(45);
    expect(viewerListProg.body.data.updates[0].work_items.length).toBe(2);
  });

  it('supports logged-in user password change and Admin governance endpoints', async () => {
    // Non-admin blocked from /admin/*
    const nonAdminStats = await request(app)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${editorToken}`);
    expect(nonAdminStats.status).toBe(403);

    // Admin dashboard stats, projects list, audit logs
    const statsRes = await request(app)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.stats.users.total).toBeGreaterThanOrEqual(4);
    expect(statsRes.body.data.stats.drawings).toBeGreaterThanOrEqual(3);
    expect(statsRes.body.data.stats.progressUpdates).toBeGreaterThanOrEqual(1);

    const adminProjs = await request(app)
      .get('/api/v1/admin/projects?includeDeleted=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminProjs.status).toBe(200);
    expect(adminProjs.body.data.projects.length).toBeGreaterThanOrEqual(1);

    const adminLogs = await request(app)
      .get('/api/v1/admin/audit-logs?limit=50')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminLogs.status).toBe(200);
    expect(adminLogs.body.data.logs.length).toBeGreaterThanOrEqual(1);

    // Admin permanent delete requires soft-delete first
    const tempProjRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Dự án tạm để xóa vĩnh viễn', payload: SAMPLE_PAYLOAD });
    const tempProjId = tempProjRes.body.data.project.id as string;

    const purgeActiveFail = await request(app)
      .delete(`/api/v1/admin/projects/${tempProjId}/permanent`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(purgeActiveFail.status).toBe(400);

    await request(app)
      .delete(`/api/v1/projects/${tempProjId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const purgeTrashedOk = await request(app)
      .delete(`/api/v1/admin/projects/${tempProjId}/permanent`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(purgeTrashedOk.status).toBe(200);

    // Logged-in user changes their own password
    const wrongOldPw = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ currentPassword: 'WrongPassword1', newPassword: 'NewViewer@2026' });
    expect(wrongOldPw.status).toBe(400);

    const changePwOk = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ currentPassword: 'Password123', newPassword: 'NewViewer@2026' });
    expect(changePwOk.status).toBe(200);

    const oldLoginFail = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'viewer@kubo.vn', password: 'Password123' });
    expect(oldLoginFail.status).toBe(401);

    const newLoginOk = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'viewer@kubo.vn', password: 'NewViewer@2026' });
    expect(newLoginOk.status).toBe(200);

    // Self-registered user appears immediately in Admin registered accounts list (/admin/users) with session & audit info
    const selfRegRes = await request(app).post('/api/v1/auth/register').send({
      email: 'newguest@kubo.vn',
      password: 'GuestPassword123',
      fullName: 'Khách Đăng Ký Mới',
    });
    expect(selfRegRes.status).toBe(201);

    const adminUsersRes = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminUsersRes.status).toBe(200);
    const regRow = adminUsersRes.body.data.users.find(
      (u: { email: string }) => u.email === 'newguest@kubo.vn'
    );
    expect(regRow).toBeDefined();
    expect(regRow.fullName).toBe('Khách Đăng Ký Mới');
    expect(regRow.activeSessionCount).toBeGreaterThanOrEqual(1);
    expect(regRow.lastLoginAt).toBeTruthy();

    // Non-admin blocked from /admin/users
    const nonAdminUsers = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${editorToken}`);
    expect(nonAdminUsers.status).toBe(403);
  });

  it('supports Org Pricebook CRUD, Client Portal comments/approvals on Share Links, and Live Presence heartbeats', async () => {
    // 1. Admin creates Org Pricebook item; Member can read it, Member cannot mutate it
    const createPb = await request(app)
      .post('/api/v1/pricebook')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'DG-CAM-01',
        name: 'Camera IP thân trụ chuẩn công ty',
        targetType: 'site_device',
        targetKey: 'bullet_camera',
        unit: 'bộ',
        unitPrice: 13800000,
        region: 'Miền Bắc',
      });
    expect(createPb.status).toBe(200);
    const pbId = createPb.body.data.item.id as string;

    const memberReadPb = await request(app)
      .get('/api/v1/pricebook')
      .set('Authorization', `Bearer ${editorToken}`);
    expect(memberReadPb.status).toBe(200);
    expect(memberReadPb.body.data.items.some((x: { id: string }) => x.id === pbId)).toBe(true);

    const memberWritePb = await request(app)
      .post('/api/v1/pricebook')
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        code: 'DG-X',
        name: 'Blocked',
        targetType: 'material',
        targetKey: 'mat-paint',
        unit: 'm2',
        unitPrice: 100,
      });
    expect(memberWritePb.status).toBe(403);

    // 2. Public Share Link Client Portal: comment + E-Sign approval
    const shareRes = await request(app)
      .post(`/api/v1/projects/${projectId}/share-links`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(shareRes.status).toBe(201);
    const token = shareRes.body.data.shareLink.token as string;

    const addCmt = await request(app)
      .post(`/api/v1/share/${token}/portal/comments`)
      .send({
        authorName: 'Đại diện Chủ đầu tư',
        authorRole: 'client',
        scope: 'site',
        floorIndex: 0,
        text: 'Đề nghị xoay camera cổng chính sang phải 15 độ.',
      });
    expect(addCmt.status).toBe(201);

    const addApp = await request(app)
      .post(`/api/v1/share/${token}/portal/approval`)
      .send({
        status: 'approved',
        reviewerName: 'Trưởng Ban QLDA',
        reviewerOrg: 'Chủ đầu tư',
        note: 'Thống nhất phương án triển khai.',
      });
    expect(addApp.status).toBe(201);

    const portalState = await request(app).get(`/api/v1/share/${token}/portal`);
    expect(portalState.status).toBe(200);
    expect(portalState.body.data.comments.length).toBeGreaterThanOrEqual(1);
    expect(portalState.body.data.latestApproval?.status).toBe('approved');

    // 3. Live Presence & Soft-Lock Heartbeat
    const beat1 = await request(app)
      .post(`/api/v1/projects/${projectId}/presence/heartbeat`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ scope: 'building', floorIndex: 0, lockedZone: 'zone-k15' });
    expect(beat1.status).toBe(200);
    expect(beat1.body.data.active.length).toBeGreaterThanOrEqual(1);

    const beat2 = await request(app)
      .post(`/api/v1/projects/${projectId}/presence/heartbeat`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ scope: 'building', floorIndex: 0 });
    expect(beat2.status).toBe(200);
    expect(beat2.body.data.active.length).toBeGreaterThanOrEqual(2);

    const leave = await request(app)
      .delete(`/api/v1/projects/${projectId}/presence`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(leave.status).toBe(200);
  });

  it('supports high-speed Admin Bootstrap, Transfer Owner, Share Revoke, Storage Cleanup, Org Settings/Broadcast, Bulk Pricebook, and Performance Headers', async () => {
    // 1. Single-roundtrip Admin Bootstrap with Server-Timing & X-Response-Time headers
    const bootRes = await request(app)
      .get('/api/v1/admin/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Accept-Encoding', 'gzip');
    expect(bootRes.status).toBe(200);
    expect(bootRes.headers['x-response-time']).toBeTruthy();
    expect(bootRes.headers['server-timing']).toContain('api;dur=');
    expect(bootRes.body.data.stats).toBeDefined();
    expect(Array.isArray(bootRes.body.data.users)).toBe(true);
    expect(Array.isArray(bootRes.body.data.projects)).toBe(true);
    expect(Array.isArray(bootRes.body.data.shareLinks)).toBe(true);
    expect(Array.isArray(bootRes.body.data.storage)).toBe(true);
    expect(bootRes.body.data.settings).toBeDefined();

    // 2. Quick project status update + Transfer Ownership
    const statusRes = await request(app)
      .patch(`/api/v1/admin/projects/${projectId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' });
    expect(statusRes.status).toBe(200);

    const editorUser = bootRes.body.data.users.find(
      (u: { email: string }) => u.email === 'editor@kubo.vn'
    );
    expect(editorUser).toBeDefined();
    const transferRes = await request(app)
      .post(`/api/v1/admin/projects/${projectId}/transfer-owner`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newOwnerUserId: editorUser.id });
    expect(transferRes.status).toBe(200);

    // 3. Bulk Pricebook import
    const bulkPb = await request(app)
      .post('/api/v1/pricebook/bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        items: [
          {
            code: 'DG-BULK-1',
            name: 'Cáp quang 12FO',
            targetType: 'site_cable',
            targetKey: 'fiber_optic',
            unit: 'm',
            unitPrice: 42000,
            region: 'Miền Nam',
          },
          {
            code: 'DG-BULK-2',
            name: 'Tủ Rack 42U',
            targetType: 'furniture',
            targetKey: 'server_rack_42u',
            unit: 'tủ',
            unitPrice: 18500000,
            region: 'Miền Bắc',
          },
        ],
      });
    expect(bulkPb.status).toBe(200);
    expect(bulkPb.body.data.importedCount).toBe(2);

    // 4. Org Branding, Broadcast Banner & Self-Register Security Policy enforcement
    const saveSettings = await request(app)
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        companyName: 'KUBO ENTERPRISE JSC',
        taxCode: '0109999888',
        allowSelfRegister: false,
        minPasswordLength: 10,
        broadcastMessage: 'Đã cập nhật đơn giá Q1/2026!',
        broadcastLevel: 'success',
        broadcastActive: true,
      });
    expect(saveSettings.status).toBe(200);

    // Member reads org context (Branding + Broadcast)
    const orgCtx = await request(app)
      .get('/api/v1/org/context')
      .set('Authorization', `Bearer ${editorToken}`);
    expect(orgCtx.status).toBe(200);
    expect(orgCtx.body.data.settings.companyName).toBe('KUBO ENTERPRISE JSC');
    expect(orgCtx.body.data.settings.broadcastActive).toBe(true);

    // Self-registration is now blocked by policy!
    const blockedReg = await request(app).post('/api/v1/auth/register').send({
      email: 'blocked@kubo.vn',
      password: 'LongPassword123',
      fullName: 'Blocked User',
    });
    expect(blockedReg.status).toBe(403);

    // Re-enable self-register cleanly
    await request(app)
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ allowSelfRegister: true, minPasswordLength: 8 });

    // 5. Storage cleanup & Revoke Share Link + Emergency Revoke All Sessions
    const cleanupRes = await request(app)
      .post('/api/v1/admin/storage/cleanup')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ purgeTrashOlderThanDays: 30, keepRevisionsPerProject: 5 });
    expect(cleanupRes.status).toBe(200);

    const activeShare = bootRes.body.data.shareLinks.find(
      (l: { revokedAt: string | null }) => !l.revokedAt
    );
    if (activeShare) {
      const revLink = await request(app)
        .delete(`/api/v1/admin/share-links/${activeShare.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(revLink.status).toBe(200);
    }

    const revAll = await request(app)
      .post('/api/v1/admin/users/revoke-all-sessions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revAll.status).toBe(200);
  });

  it('allows toggling Cloud project visibility between private and public_org (everyone in org can view)', async () => {
    const ownerJwt = editorToken;
    const outsiderJwt = outsiderToken;

    // 1. Create project (defaults to 'private')
    const createRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        name: 'Dự án Kho K61 — Kiểm thử công khai',
        clientName: 'BCHH',
        payload: SAMPLE_PAYLOAD,
      });
    expect(createRes.status).toBe(201);
    const visProjId = createRes.body.data.project.id as string;
    expect(createRes.body.data.project.visibility).toBe('private');

    // 2. Outsider cannot see or open it while private
    const listBefore = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.data.projects.some((p: { id: string }) => p.id === visProjId)).toBe(false);

    const getBefore = await request(app)
      .get(`/api/v1/projects/${visProjId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(getBefore.status).toBe(403);

    // 3. Owner sets visibility -> 'public_org'
    const makePublic = await request(app)
      .patch(`/api/v1/projects/${visProjId}/visibility`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ visibility: 'public_org' });
    expect(makePublic.status).toBe(200);
    expect(makePublic.body.data.project.visibility).toBe('public_org');

    // 4. Outsider now sees it in Cloud list with myRole='viewer' and can open it, but cannot edit or flip visibility
    const listAfter = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(listAfter.status).toBe(200);
    const pubItem = listAfter.body.data.projects.find((p: { id: string }) => p.id === visProjId);
    expect(pubItem).toBeDefined();
    expect(pubItem.visibility).toBe('public_org');
    expect(pubItem.myRole).toBe('viewer');

    const getAfter = await request(app)
      .get(`/api/v1/projects/${visProjId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(getAfter.status).toBe(200);
    expect(getAfter.body.data.project.myRole).toBe('viewer');

    const outsiderEdit = await request(app)
      .put(`/api/v1/projects/${visProjId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({ name: 'Hack', payload: SAMPLE_PAYLOAD });
    expect(outsiderEdit.status).toBe(403);

    const outsiderFlip = await request(app)
      .patch(`/api/v1/projects/${visProjId}/visibility`)
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({ visibility: 'private' });
    expect(outsiderFlip.status).toBe(403);

    // 5. Owner switches back to 'private' -> outsider loses access immediately
    const makePrivate = await request(app)
      .patch(`/api/v1/projects/${visProjId}/visibility`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ visibility: 'private' });
    expect(makePrivate.status).toBe(200);
    expect(makePrivate.body.data.project.visibility).toBe('private');

    const getPrivateAgain = await request(app)
      .get(`/api/v1/projects/${visProjId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(getPrivateAgain.status).toBe(403);
  });
});
