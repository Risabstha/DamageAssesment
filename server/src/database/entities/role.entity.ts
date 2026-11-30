import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

//? Using seperate role entity (table) to manage user roles and to easily scale if new roles are needed in the future
export type RoleName = 'user' | 'admin' | 'superadmin';

@Entity('roles')
export class RoleEntity {
  @PrimaryGeneratedColumn()
  role_id: number;

  @Column({ type: 'varchar', length: 10, unique: true })
  name: RoleName;
}
