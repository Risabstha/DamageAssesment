import type { DataSource } from 'typeorm';
import { RoleEntity } from '../src/database/entities/role.entity.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { createTestDatabase, closeTestDatabase } from './postgres.js';
import { CreateAccountsAndReports1796011200000 } from '../src/database/migrations/1796011200000-create-accounts-and-reports.js';
import { CreateRoles1796012400000 } from '../src/database/migrations/1796012400000-create-roles.js';

describe('roles migration', () => {
  let database: DataSource;
  let prefix: string;

  beforeAll(async () => {
    database = await createTestDatabase([
      CreateAccountsAndReports1796011200000,
      CreateRoles1796012400000,
    ]);
    if (database.options.type !== 'postgres' || !database.options.schema) {
      throw new Error('Roles tests require an isolated PostgreSQL schema.');
    }
    prefix = `"${database.options.schema}"`;
    await database.undoLastMigration();
    await database.query(`
      INSERT INTO ${prefix}.users (id, username, email, salt, password_hash, role)
      VALUES
        (1, 'legacyuser', 'legacyuser@example.com', $1, $2, 'user'),
        (2, 'legacyadmin', 'legacyadmin@example.com', $1, $2, 'admin')
    `, ['a'.repeat(32), 'b'.repeat(128)]);
    await database.runMigrations();
  });

  afterAll(async () => {
    await closeTestDatabase(database);
  });

  it('preserves existing user/admin assignments and seeds all three roles', async () => {
    const users = await database.getRepository(UserEntity).find({
      select: { id: true, role: { name: true } },
      relations: { role: true }, order: { id: 'ASC' },
    });
    expect(users.map((user) => ({ id: user.id, role: user.role.name }))).toEqual([
      { id: 1, role: 'user' }, { id: 2, role: 'admin' },
    ]);
    const roles = await database.getRepository(RoleEntity).find({ order: { role_id: 'ASC' } });
    expect(roles.map((role) => role.name)).toEqual(['user', 'admin', 'superadmin']);
  });

  it('requires valid role references and prevents deleting assigned roles', async () => {
    await expect(database.getRepository(UserEntity).update(1, { role_id: -1 }))
      .rejects.toMatchObject({ driverError: { code: '23503' } });
    await expect(database.query(`UPDATE ${prefix}.users SET role_id = NULL WHERE id = 1`))
      .rejects.toMatchObject({ driverError: { code: '23502' } });
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'user' });
    await expect(database.getRepository(RoleEntity).delete(role.role_id))
      .rejects.toMatchObject({ driverError: { code: '23503' } });
  });

  it('supports superadmin assignments without silently downgrading them on rollback', async () => {
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'superadmin' });
    await database.getRepository(UserEntity).update(2, { role_id: role.role_id });
    await expect(database.undoLastMigration())
      .rejects.toThrow('Reassign superadmin users before reverting the roles migration.');
    const user = await database.getRepository(UserEntity).findOneOrFail({
      select: { id: true, role: { name: true } },
      where: { id: 2 }, relations: { role: true },
    });
    expect(user.role.name).toBe('superadmin');
  });
});
