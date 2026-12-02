import { ReportEntity } from '../src/database/entities/report.entity.js';
import { AddReportPublicId1796019000000 } from '../src/database/migrations/1796019000000-add-report-public-id.js';
import { createTestDatabase, closeTestDatabase } from './postgres.js';

describe('report public ID migration', () => {
  it('backfills unique UUIDs without changing existing report data and assigns UUIDs to new reports', async () => {
    const database = await createTestDatabase();
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres' || !database.options.schema?.startsWith('test_'))
        throw new Error('Public ID tests require an isolated PostgreSQL schema.');
      const prefix = `"${database.options.schema}"`;
      const migration = new AddReportPublicId1796019000000();
      await migration.down(runner);
      await database.query(`
        INSERT INTO ${prefix}.users (id, username, email, salt, password_hash, role_id)
        VALUES (1, 'reportuser', 'reportuser@example.com', 'salt', 'hash', 1);
        INSERT INTO ${prefix}.reports (user_id, name, geometry, results, area_km2)
        VALUES (1, 'First', '{}', '{}', 1), (1, 'Second', '{}', '{}', 2);
      `);
      const before = await database.query(`SELECT * FROM ${prefix}.reports ORDER BY id`);
      await migration.up(runner);
      const reports = await database.getRepository(ReportEntity).find({ order: { id: 'ASC' } });
      expect(reports).toHaveLength(2);
      for (const report of reports)
        expect(report.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(reports[0].public_id).not.toBe(reports[1].public_id);
      expect(await database.query(`
        SELECT id, user_id, name, geometry, results, area_km2, created_at FROM ${prefix}.reports ORDER BY id
      `)).toEqual(before);
      const created = await database.getRepository(ReportEntity).save({
        user_id: 1, name: 'New', geometry: {}, results: {}, area_km2: 3,
      });
      expect(created.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect([reports[0].public_id, reports[1].public_id]).not.toContain(created.public_id);
      await expect(database.getRepository(ReportEntity).update(created.id, { public_id: reports[0].public_id }))
        .rejects.toMatchObject({ driverError: { code: '23505', constraint: 'reports_public_id_key' } });
      await expect(database.query(`UPDATE ${prefix}.reports SET public_id = NULL WHERE id = $1`, [created.id]))
        .rejects.toMatchObject({ driverError: { code: '23502' } });
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });
});
