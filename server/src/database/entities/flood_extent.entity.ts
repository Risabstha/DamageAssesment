import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export interface FloodInputSources {
  a: { path: string; band: number };
  b: { path: string; band: number };
  aoi: string | null;
}

export interface FloodOutputPaths {
  preview_img: string | null;
  shapefile: string | null;
  masktif: string | null;
  geojson: string | null;
  legacy_path?: string;
  legacy_preview_url?: string | null;
}

@Entity('flood_extents')
export class FloodExtentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'uuid', unique: true, default: () => 'gen_random_uuid()' })
  public_id: string;

  @Column({ type: 'integer', nullable: true })
  user_id: number | null;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'jsonb' })
  resulting_image: FloodOutputPaths;

  @Column({ type: 'jsonb', nullable: true })
  input_sources: FloodInputSources | null;

  @Column({ type: 'varchar', length: 200 })
  spectral_indices: string;        //* NDVI or NDWI 

  @Column({ type: 'jsonb' })
  geometry: unknown;        //* geometry of the flood extent (GeoJSON format)

  @Column({ type: 'jsonb' })
  results: unknown;         //* analysis results for the flood extent

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
