import type { DataSource } from 'typeorm';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import { DashboardRepository } from '../src/dashboard/dashboard.repository.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { ReportEntity } from '../src/database/entities/report.entity.js';
import { RoleEntity } from '../src/database/entities/role.entity.js';
import { closeTestDatabase, createTestDatabase } from './postgres.js';

describe('dashboard counts with PostgreSQL', () => {
  let database: DataSource;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    if (database) await closeTestDatabase(database);
  });

  it('counts roles and saved reports according to account visibility', async () => {
    const users = database.getRepository(UserEntity);
    const roles = database.getRepository(RoleEntity);
    const reports = database.getRepository(ReportEntity);
    const service = new DashboardService(new DashboardRepository(users, reports, roles));
    const userRole = await roles.findOneByOrFail({ name: 'user' });
    const adminRole = await roles.findOneByOrFail({ name: 'admin' });
    const superadminRole = await roles.findOneByOrFail({ name: 'superadmin' });
    const [regular, admin, superadmin] = await users.save([
      { username: 'regular', email: 'regular@example.com', email_verified: false, role_id: userRole.role_id, salt: 'salt', password_hash: 'hash' },
      { username: 'admin', email: 'admin@example.com', email_verified: true, role_id: adminRole.role_id, salt: 'salt', password_hash: 'hash' },
      { username: 'superadmin', email: 'superadmin@example.com', email_verified: true, role_id: superadminRole.role_id, salt: 'salt', password_hash: 'hash' },
    ]);
    const saved = await reports.save([
      { user_id: regular.id, name: 'User report', geometry: {}, results: {}, area_km2: 1 },
      { user_id: admin.id, name: 'Admin report', geometry: {}, results: {}, area_km2: 1 },
      { user_id: superadmin.id, name: 'Superadmin report', geometry: {}, results: {}, area_km2: 1 },
      { user_id: null, name: 'Anonymous report', geometry: {}, results: {}, area_km2: 1 },
    ]);

    await expect(service.counts('admin')).resolves.toEqual({
      user: 2, detection_results: 3, roles: 3,
    });
    await expect(service.counts('superadmin')).resolves.toEqual({
      user: 3, detection_results: 4, roles: 3, admin: 1,
    });

    await reports.delete(saved[3].id);
    await expect(service.counts('admin')).resolves.toEqual({
      user: 2, detection_results: 2, roles: 3,
    });
  });
});
