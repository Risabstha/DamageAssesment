import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('sessions')
export class SessionEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  token_hash: string;

  @Column({ type: 'integer' })
  user_id: number;

  @Column({ type: 'timestamptz' })
  expires_at: Date;
}
