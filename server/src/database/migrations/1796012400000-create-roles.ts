import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRoles1796012400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      CREATE TABLE ${prefix}.roles (
        role_id SERIAL PRIMARY KEY,
        name VARCHAR(10) NOT NULL UNIQUE CHECK (name IN ('user', 'admin', 'superadmin'))
      );
      INSERT INTO ${prefix}.roles (name) VALUES ('user'), ('admin'), ('superadmin');
      ALTER TABLE ${prefix}.users ADD COLUMN role_id INTEGER;
      UPDATE ${prefix}.users AS users
        SET role_id = roles.role_id
        FROM ${prefix}.roles AS roles
        WHERE users.role = roles.name;
      ALTER TABLE ${prefix}.users
        ALTER COLUMN role_id SET NOT NULL,
        ADD CONSTRAINT users_role_id_fkey FOREIGN KEY (role_id)
          REFERENCES ${prefix}.roles(role_id) ON DELETE RESTRICT ON UPDATE CASCADE;
      CREATE INDEX users_role_id_idx ON ${prefix}.users(role_id);
      ALTER TABLE ${prefix}.users DROP COLUMN role;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      DO $roles$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM ${prefix}.users AS users
          JOIN ${prefix}.roles AS roles ON roles.role_id = users.role_id
          WHERE roles.name = 'superadmin'
        ) THEN
          RAISE EXCEPTION 'Reassign superadmin users before reverting the roles migration.';
        END IF;
      END;
      $roles$;
      ALTER TABLE ${prefix}.users ADD COLUMN role VARCHAR(5) NOT NULL DEFAULT 'user'
        CHECK (role IN ('user', 'admin'));
      UPDATE ${prefix}.users AS users
        SET role = roles.name
        FROM ${prefix}.roles AS roles
        WHERE users.role_id = roles.role_id;
      ALTER TABLE ${prefix}.users DROP COLUMN role_id;
      DROP TABLE ${prefix}.roles;
    `);
  }
}
