import { Injectable, NotFoundException } from '@nestjs/common';
import type { ReportEntity } from '../database/entities/report.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { WatershedRepository } from './watershed.respository.js';

@Injectable()
export class ReportsService {
  constructor(
    private readonly reports: WatershedRepository,
  ) {}

  async save(userId: number | null, name: string, geometry: unknown, results: unknown, area: number) {
    const report = await this.reports.save(userId, name, geometry, results, area);
    return { id: report.id, public_id: report.public_id };
  }

  async history(userId: number, page: number, limit: number) {
    const [reports, total] = await this.reports.history(userId, page, limit);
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

  async adminList(role: RoleName, { page, limit }: PaginationInput, email?: string) {
    const { rows, total } = await this.reports.adminList(role, { page, limit }, email);
    return {
      reports: rows.map(row => ({
        id: row.id, user_username: row.user_username, user_email: row.user_email,
        name: row.name || `Report #${row.internal_id}`,
        area_km2: row.area_km2,
        created_at: this.createdAt(row),
        updated_at: this.updatedAt(row),
        geometry: row.geometry,
      })),
      page, limit, total, totalPages: Math.ceil(total / limit),
    };
  }

  async adminDetail(role: RoleName, id: string) {
    const row = await this.reports.adminDetail(role, id);
    if (!row) throw new NotFoundException('Report not found.');
    return {
      id: row.id, user_username: row.user_username, user_email: row.user_email,
      name: row.name || `Report #${row.internal_id}`,
      geometry: row.geometry, results: row.results, area_km2: row.area_km2,
      created_at: this.createdAt(row),
      updated_at: this.updatedAt(row),
    };
  }

  async adminDeleteMany(ids: string[]) {
    const deleted = await this.reports.adminDeleteMany(ids);
    return { success: true, deleted };
  }

  async adminDeleteAll() {
    const result = await this.reports.adminDeleteAll();
    return { success: true, deleted: result.affected };
  }

  async adminRename(id: string, name: string) {
    const result = await this.reports.adminRename(id, name);
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true, name };   //* name: name
  }

  async detail(userId: number, id: string, userPublicId: string) {
    const report = await this.reports.findByOwner(userId, id);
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
    const report = await this.reports.findGeometryByOwner(userId, id);
    if (!report) throw new NotFoundException('Report not found.');
    return report.geometry;
  }

  async delete(userId: number, id: string) {
    const result = await this.reports.deleteByOwner(userId, id);
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true };
  }

  async rename(userId: number, id: string, name: string) {
    const result = await this.reports.renameByOwner(userId, id, name);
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
