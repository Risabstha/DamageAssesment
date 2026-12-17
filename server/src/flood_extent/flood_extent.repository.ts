import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { FloodExtentEntity } from '../database/entities/flood_extent.entity.js';

type FloodExtentData = Pick<
  FloodExtentEntity,
  'public_id' | 'user_id' | 'name' | 'resulting_image' |
  'input_sources' | 'spectral_indices' | 'geometry' | 'results'
> & { id?: number };

@Injectable()
export class FloodExtentRepository {
  constructor(
    @InjectRepository(FloodExtentEntity)
    private readonly floodExtents: Repository<FloodExtentEntity>,
  ) {}

  findByOwner(publicId: string, userId: number) {
    return this.floodExtents.findOneBy({ public_id: publicId, user_id: userId });
  }

  save(data: FloodExtentData) {
    return this.floodExtents.save(data);
  }
}