import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { FloodExtentEntity } from '../database/entities/flood_extent.entity.js';
import { UserEntity } from '../database/entities/user.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';

export interface AdminFloodRow {
  internal_id: number;
  id: string;
  user_username: string | null;
  user_email: string | null;
  name: string;
  spectral_indices: string;
  results: unknown;
  created_at: Date;
  updated_at: Date;
}

export interface OwnerFloodRow {
  id: string;
  name: string;
  spectral_indices: string;
  created_at: Date;
  updated_at: Date;
}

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

  async listByOwner(userId: number, { page, limit }: PaginationInput) {
    const query = this.floodExtents.createQueryBuilder('report')
      .select('report.public_id', 'id')
      .addSelect('report.name', 'name')
      .addSelect('report.spectral_indices', 'spectral_indices')
      .addSelect('report.created_at', 'created_at')
      .addSelect('report.updated_at', 'updated_at')
      .where('report.user_id = :userId', { userId });
    const total = await query.getCount();
    const rows = await query.orderBy('report.created_at', 'DESC')
      .addOrderBy('report.id', 'DESC')
      .offset((page - 1) * limit).limit(limit).getRawMany<OwnerFloodRow>();
    return { rows, total };
  }

  save(data: FloodExtentData) {
    return this.floodExtents.save(data);
  }

  async withLockedOwner<T>(
    publicId: string,
    userId: number,
    action: (record: FloodExtentEntity, save: (data: FloodExtentData) => Promise<FloodExtentEntity>) => Promise<T>,
  ): Promise<T> {
    return this.floodExtents.manager.transaction(async manager => {
      const reports = manager.getRepository(FloodExtentEntity);
      const record = await reports.findOne({
        where: { public_id: publicId, user_id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!record) throw new NotFoundException('Flood analysis not found');
      return action(record, data => reports.save(data));
    });
  }

  async renameByOwner(publicId: string, userId: number, name: string) {
     const same_name = await this.floodExtents.findOneBy({ public_id: publicId, name });
        if (same_name)
          throw new BadRequestException(
            'Report name cannot be the same as the existing.',
          );
    return this.floodExtents.update({ public_id: publicId, user_id: userId }, { name });
  }

  private visibleReports(role: RoleName) {
    const query = this.floodExtents.createQueryBuilder('report')
      .leftJoin(UserEntity, 'owner', 'owner.id = report.user_id')
      .leftJoin(RoleEntity, 'ownerRole', 'ownerRole.role_id = owner.role_id');
    if (role !== 'superadmin') {
      query.andWhere('(owner.id IS NULL OR ownerRole.name != :excludedRole)', { excludedRole: 'superadmin' });
    }
    return query;
  }

  async adminList(role: RoleName, { page, limit }: PaginationInput, email?: string) {
    const query = this.visibleReports(role)
      .select('report.id', 'internal_id')
      .addSelect('report.public_id', 'id')
      .addSelect('owner.username', 'user_username')
      .addSelect('owner.email', 'user_email')
      .addSelect('report.name', 'name')
      .addSelect('report.results', 'results')
      .addSelect('report.spectral_indices', 'spectral_indices')
      .addSelect('report.created_at', 'created_at')
      .addSelect('report.updated_at', 'updated_at');
    if (email !== undefined) query.andWhere('owner.email = :email', { email });
    const total = await query.getCount();
    const rows = await query.orderBy('report.id', 'DESC')
      .offset((page - 1) * limit).limit(limit).getRawMany<AdminFloodRow>();
    return { rows, total };
  }

  adminDetail(role: RoleName, id: string) {
    return this.visibleReports(role)
      .select('report.id', 'internal_id')
      .addSelect('report.public_id', 'id')
      .addSelect('owner.username', 'user_username')
      .addSelect('owner.email', 'user_email')
      .addSelect('report.name', 'name')
      .addSelect('report.spectral_indices', 'spectral_indices')
      .addSelect('report.geometry', 'geometry')
      .addSelect('report.results', 'results')
      .addSelect('report.created_at', 'created_at')
      .addSelect('report.updated_at', 'updated_at')
      .andWhere('report.public_id = :id', { id })
      .getRawOne<AdminFloodRow & { geometry: unknown; results: unknown }>();
  }

  async adminRename(id: string, name: string) {
    const same_name = await this.floodExtents.findOneBy({ public_id: id, name });
    if (same_name)
      throw new BadRequestException(
        'Report name cannot be the same as the existing.',
      );
    return this.floodExtents.update({ public_id: id }, { name });
  }

  async deleteByOwner(id: string, userId: number) {
    const result = await this.floodExtents.createQueryBuilder().delete()
      .where('public_id = :id AND user_id = :userId', { id, userId })
      .returning('public_id').execute();
    return (result.raw as { public_id: string }[]).map(row => row.public_id);
  }

  async adminDeleteMany(ids: string[]) {
    return this.floodExtents.manager.transaction(async manager => {
      const result = await manager.createQueryBuilder().delete().from(FloodExtentEntity)
        .where('public_id = ANY(CAST(:ids AS uuid[]))', { ids })
        .returning('public_id').execute();
      if (result.affected !== ids.length) throw new NotFoundException('Flood analysis not found');
      return (result.raw as { public_id: string }[]).map(row => row.public_id);
    });
  }

  async adminDeleteAll() {
    const result = await this.floodExtents.createQueryBuilder().delete()
      .returning('public_id').execute();
    return (result.raw as { public_id: string }[]).map(row => row.public_id);
  }
}