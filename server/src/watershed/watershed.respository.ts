import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ReportEntity } from '../database/entities/report.entity.js';
import { UserEntity } from '../database/entities/user.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';

export interface AdminReportRow {
  internal_id: number;
  id: string;
  user_username: string | null;
  user_email: string | null;
  name: string;
  area_km2: number;
  geometry?: unknown;
  created_at: Date;
  updated_at: Date;
}

@Injectable()
export class WatershedRepository {
  constructor(
    @InjectRepository(ReportEntity)
    private readonly reports: Repository<ReportEntity>,
  ) {}

  save(
    userId: number | null,
    name: string,
    geometry: unknown,
    results: unknown,
    area: number,
  ) {
    return this.reports.save({
      user_id: userId,
      name,
      geometry,
      results,
      area_km2: area,
    });
  }

  history(userId: number, page: number, limit: number) {
    return this.reports.findAndCount({
      where: { user_id: userId },
      select: {
        id: true,
        public_id: true,
        name: true,
        area_km2: true,
        created_at: true,
      },
      order: { id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async adminList(
    role: RoleName,
    { page, limit }: PaginationInput,
    email?: string,
  ) {
    const query = this.adminVisibleReports(role)
      .select('report.id', 'internal_id')
      .addSelect('report.public_id', 'id')
      .addSelect('owner.username', 'user_username')
      .addSelect('owner.email', 'user_email')
      .addSelect('report.name', 'name')
      .addSelect('report.area_km2', 'area_km2')
      .addSelect('report.geometry', 'geometry')
      .addSelect('report.created_at', 'created_at')
      .addSelect('report.updated_at', 'updated_at');
    if (email !== undefined) query.andWhere('owner.email = :email', { email });
    const total = await query.getCount();
    const rows = await query
      .orderBy('report.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<AdminReportRow>();
    return { rows, total };
  }

  adminDetail(role: RoleName, id: string) {
    return this.adminVisibleReports(role)
      .select('report.id', 'internal_id')
      .addSelect('report.public_id', 'id')
      .addSelect('owner.username', 'user_username')
      .addSelect('owner.email', 'user_email')
      .addSelect('report.name', 'name')
      .addSelect('report.geometry', 'geometry')
      .addSelect('report.results', 'results')
      .addSelect('report.area_km2', 'area_km2')
      .addSelect('report.created_at', 'created_at')
      .addSelect('report.updated_at', 'updated_at')
      .andWhere('report.public_id = :id', { id })
      .getRawOne<AdminReportRow & { geometry: unknown; results: unknown }>();
  }

  private adminVisibleReports(role: RoleName) {
    const query = this.reports
      .createQueryBuilder('report')
      .leftJoin(UserEntity, 'owner', 'owner.id = report.user_id')
      .leftJoin(RoleEntity, 'ownerRole', 'ownerRole.role_id = owner.role_id');
    if (role !== 'superadmin') {
      query.andWhere('(owner.id IS NULL OR ownerRole.name != :excludedRole)', {
        excludedRole: 'superadmin',
      });
    }
    return query;
  }

  adminDeleteMany(ids: string[]) {
    return this.reports.manager.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .delete()
        .from(ReportEntity)
        .where('public_id = ANY(CAST(:ids AS uuid[]))', { ids })
        .execute();
      if (result.affected !== ids.length)
        throw new NotFoundException('Report not found.');
      return result.affected;
    });
  }

  adminDeleteAll() {
    return this.reports.createQueryBuilder().delete().execute();
  }

  async adminRename(id: string, name: string) {
    const same_name = await this.reports.findOneBy({ public_id: id, name });
    if (same_name)
      throw new BadRequestException(
        'Report name cannot be the same as the existing.',
      );
    return this.reports.update({ public_id: id }, { name });
  }

  findByOwner(userId: number, id: string) {
    return this.reports.findOneBy({ public_id: id, user_id: userId });
  }

  findGeometryByOwner(userId: number, id: string) {
    return this.reports.findOne({
      where: { public_id: id, user_id: userId },
      select: { id: true, geometry: true },
    });
  }

  deleteByOwner(userId: number, id: string) {
    return this.reports.delete({ public_id: id, user_id: userId });
  }

  async renameByOwner(userId: number, id: string, name: string) {
    const same_name = await this.reports.findOneBy({ public_id: id, name });
    if (same_name)
      throw new BadRequestException(
        'Report name cannot be the same as the existing.',
      );
    return this.reports.update({ public_id: id, user_id: userId }, { name });
  }
}
