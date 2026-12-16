import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReportEntity } from '../database/entities/report.entity.js';
import { UserEntity } from '../database/entities/user.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';

interface AdminReportRow {
  internal_id: number;
  id: string;
  user_username: string | null;
  user_email: string | null;
  name: string;
  area_km2: number;
  created_at: Date;
  updated_at: Date;
}

/*
  ? QueryBuilder in TypeORM allows you to construct SQL queries programmatically with fine-grained control. When the query is complex, involving multiple conditions, joins, or custom selections, QueryBuilder is preferred over simple repository methods. 
 ! createQueryBuilder() gives you more control over the SQL query. It’s useful for complex conditions, joins, custom selections, and PostgreSQL-specific operations such as ANY(...).
   QueryBuilder lets you control:
    * Conditions: combine .where(), .andWhere(), and .orWhere().
    * Joins: include data from related tables.
    * Selected fields: choose which columns to return.
    * Sorting and pagination: use .orderBy(), .skip(), and .take().
    * Database-specific SQL: use expressions such as PostgreSQL’s ANY(...).
 */

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(ReportEntity) private readonly reports: Repository<ReportEntity>,
  ) {}

  async save(userId: number | null, name: string, geometry: unknown, results: unknown, area: number) {
    const report = await this.reports.save({
      user_id: userId, name, geometry, results, area_km2: area,
    });
    return { id: report.id, public_id: report.public_id };
  }

  async history(userId: number, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const [reports, total] = await this.reports.findAndCount({
      where: { user_id: userId },
      select: { id: true, public_id: true, name: true, area_km2: true, created_at: true },
      order: { id: 'DESC' },
      skip: offset,
      take: limit,
    });
    return {
      reports: reports.map((report) => ({
        // id: report.id,
        id: report.public_id,
        name: report.name || `Report #${report.id}`,
        area_km2: report.area_km2,
        created_at: this.createdAt(report),
        
      })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  //? .addSelect, .getCount, .addWhere,etc are syntax for TypeORM QueryBuilder methods used to construct SQL queries programmatically.
  async adminList(role: RoleName, { page, limit }: PaginationInput, email?: string) {
    const query = this.adminVisibleReports(role)
      .select('report.id', 'internal_id')                               //* sets the initial field selection
      .addSelect('report.public_id', 'id')    
      .addSelect('owner.username', 'user_username')                     //* adds more fields without replacing the existing selection
      .addSelect('owner.email', 'user_email')
      .addSelect('report.name', 'name')
      // .addSelect('report.geometry', 'geometry')
      // .addSelect('report.results', 'results')
      .addSelect('report.area_km2', 'area_km2')
      .addSelect('report.created_at', 'created_at')
      .addSelect('report.updated_at', 'updated_at');
    if (email !== undefined) query.andWhere('owner.email = :email', { email });       //* addWhere adds condition , if email is incorrect return an empty list of reports
    const total = await query.getCount();                                             //*  executes a count query
    const rows = await query.orderBy('report.id', 'DESC')
      .offset((page - 1) * limit).limit(limit).getRawMany<AdminReportRow>();
    return {
      reports: rows.map(row => ({
        id: row.id, user_username: row.user_username, user_email: row.user_email,
        name: row.name || `Report #${row.internal_id}`,
        area_km2: row.area_km2,
        created_at: this.createdAt(row),
        updated_at: this.updatedAt(row),
      })),
      page, limit, total, totalPages: Math.ceil(total / limit),
    };
  }

  async adminDetail(role: RoleName, id: string) {
    const row = await this.adminVisibleReports(role)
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
    if (!row) throw new NotFoundException('Report not found.');
    return {
      id: row.id, user_username: row.user_username, user_email: row.user_email,
      name: row.name || `Report #${row.internal_id}`,
      geometry: row.geometry, results: row.results, area_km2: row.area_km2,
      created_at: this.createdAt(row),
      updated_at: this.updatedAt(row),
    };
  }

  private adminVisibleReports(role: RoleName) {
    const query = this.reports.createQueryBuilder('report')
      .leftJoin(UserEntity, 'owner', 'owner.id = report.user_id')
      .leftJoin(RoleEntity, 'ownerRole', 'ownerRole.role_id = owner.role_id');
    if (role !== 'superadmin') {
      query.andWhere('(owner.id IS NULL OR ownerRole.name != :excludedRole)', { excludedRole: 'superadmin' });
    }
    return query;
  }

  async adminDeleteMany(ids: string[]) {
    return this.reports.manager.transaction(async manager => {
      //! createQueryBuilder() gives you more control over the SQL query. It’s useful for complex conditions, joins, custom selections, and PostgreSQL-specific operations such as ANY(...)
      const result = await manager.createQueryBuilder().delete().from(ReportEntity)
        .where('public_id = ANY(CAST(:ids AS uuid[]))', { ids }).execute();       //* delete given ids
      // const result = await manager.getRepository(ReportEntity).delete({public_id: In(ids),});  //* does same as the query builder delete above
      if (result.affected !== ids.length) throw new NotFoundException('Report not found.');
      return { success: true, deleted: result.affected };
    });
  }

  async adminDeleteAll() {
    const result = await this.reports.createQueryBuilder().delete().execute();    //* deletes all records
    // const result = await this.reports.deleteAll();  //* does the same as the query builder delete above
    return { success: true, deleted: result.affected };
  }

  async adminRename(id: string, name: string) {
    const result = await this.reports.update({ public_id: id }, { name });
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true, name };   //* name: name
  }

  async detail(userId: number, id: string, userPublicId: string) {
    const report = await this.reports.findOneBy({ public_id: id, user_id: userId });
    if (!report) throw new NotFoundException('Report not found.');
    return {
      id: report.public_id,
      // public_id: report.public_id,
      user_public_id: userPublicId,
      name: report.name || `Report #${report.id}`,
      geometry: report.geometry,
      results: report.results,
      area_km2: report.area_km2,
      created_at: this.createdAt(report),
      updated_at: this.updatedAt(report),
    };
  }

  async geometry(userId: number, id: string) {
    const report = await this.reports.findOne({ where: { public_id: id, user_id: userId }, select: { id: true, geometry: true } });
    if (!report) throw new NotFoundException('Report not found.');
    return report.geometry;
  }

  async delete(userId: number, id: string) {
    const result = await this.reports.delete({ public_id: id, user_id: userId });
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true };
  }

  async rename(userId: number, id: string, name: string) {
    const result = await this.reports.update({ public_id: id, user_id: userId }, { name });
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true, name };
  }

  private createdAt(report: Pick<ReportEntity, 'created_at'>) {
    return report.created_at.toISOString().slice(0, 19).replace('T', ' ');
  }
  private updatedAt(report: Pick<ReportEntity, 'updated_at'>) {
    return report.updated_at.toISOString().slice(0, 19).replace('T', ' ');
  }
}
