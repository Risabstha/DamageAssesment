import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('reports')
export class ReportEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'integer' })
  user_id: number;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'jsonb' })
  geometry: unknown;

  @Column({ type: 'jsonb' })
  results: unknown;

  @Column({ type: 'double precision' })
  area_km2: number;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
