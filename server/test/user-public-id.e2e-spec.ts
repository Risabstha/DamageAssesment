import { UserEntity } from '../src/database/entities/user.entity.js';
import { AddUserPublicId1796017800000 } from '../src/database/migrations/1796017800000-add-user-public-id.js';
import { createTestDatabase, closeTestDatabase } from './postgres.js';

describe('user public ID migration', () => {
  it('backfills unique UUIDs while preserving accounts and foreign-key references', async () => {
    const database = await createTestDatabase();
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres' || !database.options.schema) {
        throw new Error('Public ID tests require an isolated PostgreSQL schema.');
      }
      const prefix = `"${database.options.schema}"`;
      const migration = new AddUserPublicId1796017800000();
      await migration.down(runner);
      await database.query(`
        INSERT INTO ${prefix}.users (id, username, email, salt, password_hash, role_id)
        VALUES (1, 'firstuser', 'first@example.com', $1, $2, 1),
               (2, 'seconduser', 'second@example.com', $1, $2, 1);
      `, ['a'.repeat(32), 'b'.repeat(128)]);
      await database.query(`
        INSERT INTO ${prefix}.sessions (token_hash, user_id, expires_at)
        VALUES ($1, 1, NOW() + INTERVAL '1 day')
      `, ['c'.repeat(64)]);
      await database.query(`
        INSERT INTO ${prefix}.reports (user_id, name, geometry, results, area_km2)
        VALUES (1, 'Existing report', '{}', '{}', 1)
      `);
      const before = await database.query(`SELECT * FROM ${prefix}.users ORDER BY id`);
      const sessions = await database.query(`SELECT * FROM ${prefix}.sessions`);
      const reports = await database.query(`SELECT * FROM ${prefix}.reports`);
      await migration.up(runner);
      const users = await database.getRepository(UserEntity).find({ order: { id: 'ASC' } });
      expect(users).toHaveLength(2);
      for (const user of users) {
        expect(user.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      }
      expect(users[0].public_id).not.toBe(users[1].public_id);
      expect(await database.query(`
        SELECT id, username, email, salt, password_hash, role_id FROM ${prefix}.users ORDER BY id
      `)).toEqual(before);
      expect(await database.query(`SELECT * FROM ${prefix}.sessions`)).toEqual(sessions);
      expect(await database.query(`SELECT * FROM ${prefix}.reports`)).toEqual(reports);
      await expect(database.getRepository(UserEntity).update(users[1].id, { public_id: users[0].public_id }))
        .rejects.toMatchObject({ driverError: { code: '23505', constraint: 'users_public_id_key' } });
      await expect(database.query(`UPDATE ${prefix}.users SET public_id = NULL WHERE id = 1`))
        .rejects.toMatchObject({ driverError: { code: '23502' } });
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });
});
