import { createHmac, scryptSync } from 'node:crypto';
import { CreateAccountsAndReports1796011200000 } from '../src/database/migrations/1796011200000-create-accounts-and-reports.js';
import { CreateRoles1796012400000 } from '../src/database/migrations/1796012400000-create-roles.js';
import { AddPasswordVersion1796016000000 } from '../src/database/migrations/1796016000000-add-password-version.js';
import { RemovePasswordVersion1796017200000 } from '../src/database/migrations/1796017200000-remove-password-version.js';
import { RoleEntity } from '../src/database/entities/role.entity.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig } from './postgres.js';

describe('password metadata removal', () => {
  it('requires peppered hashes and preserves them when removing the version column', async () => {
    const database = await createTestDatabase([
      CreateAccountsAndReports1796011200000,
      CreateRoles1796012400000,
      AddPasswordVersion1796016000000,
    ]);
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres' || !database.options.schema) {
        throw new Error('Password migration tests require an isolated PostgreSQL schema.');
      }
      const prefix = `"${database.options.schema}"`;
      const users = database.getRepository(UserEntity);
      const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'user' });
      const salt = 'a'.repeat(32);
      const password = 'Password123';
      await database.query(`
        INSERT INTO ${prefix}.users (id, username, email, salt, password_hash, role_id)
        VALUES (1, 'migrationuser', 'migration@example.com', $1, $2, $3)
      `, [salt, scryptSync(password, salt, 64).toString('hex'), role.role_id]);
      const migration = new RemovePasswordVersion1796017200000();
      await expect(migration.up(runner))
        .rejects.toThrow('Reset unpeppered passwords before removing password metadata.');

      const input = createHmac('sha256', testAuthConfig.pepper).update(password).digest();
      const hash = scryptSync(input, salt, 64).toString('hex');
      await database.query(
        `UPDATE ${prefix}.users SET password_hash = $1, password_version = 1 WHERE id = $2`,
        [hash, 1],
      );
      await migration.up(runner);
      expect((await users.findOneOrFail({
        where: { id: 1 }, select: { password_hash: true },
      })).password_hash).toBe(hash);
      await expect(database.query(`SELECT password_version FROM ${prefix}.users`))
        .rejects.toMatchObject({ driverError: { code: '42703' } });
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });
});
