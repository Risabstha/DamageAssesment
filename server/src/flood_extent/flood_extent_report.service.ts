import { Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { FloodExtentRepository } from './flood_extent.repository.js';
import { FloodExtentService } from './flood_extent.service.js';

@Injectable()
export class FloodExtentReportService {
  private readonly logger = new Logger(FloodExtentReportService.name);

  constructor(
    private readonly reports: FloodExtentRepository,
    private readonly floodExtent: FloodExtentService,
  ) {}

  async list(userId: number, pagination: PaginationInput) {
    const { rows, total } = await this.reports.listByOwner(userId, pagination);
    return {
      reports: rows.map(row => ({
        ...row,
        created_at: this.formatDate(row.created_at),
        updated_at: this.formatDate(row.updated_at),
      })),
      ...pagination,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    };
  }

  async detail(userId: number, id: string) {
    const report = await this.reports.findByOwner(id, userId);
    if (!report) throw new NotFoundException('Flood analysis not found');
    const sources = report.input_sources;
    return {
      id: report.public_id,
      name: report.name,
      spectral_indices: report.spectral_indices,
      created_at: this.formatDate(report.created_at),
      updated_at: this.formatDate(report.updated_at),
      geometry: report.geometry,
      results: report.results,
      inputs: sources ? {
        mode: sources.a.path === sources.b.path ? 'stack' : 'bands',
        firstBand: sources.a.band,
        secondBand: sources.b.band,
        hasAoi: sources.aoi !== null,
      } : null,
    };
  }

  async rename(userId: number, id: string, name: string) {
    const result = await this.reports.renameByOwner(id, userId, name);
    if (!result.affected) throw new NotFoundException('Flood analysis not found');
    return { success: true, name };
  }

  async delete(userId: number, id: string) {
    const ids = await this.reports.deleteByOwner(id, userId);
    if (!ids.length) throw new NotFoundException('Flood analysis not found');
    this.deleteFiles(ids);
    return { success: true };
  }

  async adminList(role: RoleName, pagination: PaginationInput, email?: string) {
    const { rows, total } = await this.reports.adminList(role, pagination, email);
    return {
      reports: rows.map(({ internal_id, ...row }) => ({
        ...row,
        results: this.resultFiles(row.results, row.id),
        name: row.name || `Report #${internal_id}`,
        created_at: this.formatDate(row.created_at),
        updated_at: this.formatDate(row.updated_at),
      })),
      ...pagination,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    };
  }

  async adminDetail(role: RoleName, id: string) {
    const row = await this.reports.adminDetail(role, id);
    if (!row) throw new NotFoundException('Flood analysis not found');
    const { internal_id, ...report } = row;
    return {
      ...report,
      name: row.name || `Report #${internal_id}`,
      created_at: this.formatDate(row.created_at),
      updated_at: this.formatDate(row.updated_at),
    };
  }

  async adminRename(id: string, name: string) {
    const result = await this.reports.adminRename(id, name);
    if (!result.affected) throw new NotFoundException('Flood analysis not found');
    return { success: true, name };
  }

  async adminDeleteMany(ids: string[]) {
    const deleted = await this.reports.adminDeleteMany(ids);
    this.deleteFiles(deleted);
    return { success: true, deleted: deleted.length };
  }

  async adminDeleteAll() {
    const deleted = await this.reports.adminDeleteAll();
    this.deleteFiles(deleted);
    return { success: true, deleted: deleted.length };
  }

  private resultFiles(results: unknown, id: string): object | null {
    if (results && typeof results === 'object' && !Array.isArray(results) &&
        'files' in results && results.files && typeof results.files === 'object' &&
        !Array.isArray(results.files)) {
      return results.files;
    }
    this.logger.warn(`Flood analysis ${id} has no valid result files.`);
    return null;
  }

  private deleteFiles(ids: string[]) {
    const failed: string[] = [];
    for (const id of ids) {
      try {
        this.floodExtent.cleanupUploadJob(id);
      } catch (error) {
        failed.push(id);
        this.logger.error(`Could not remove files for deleted flood analysis ${id}`, error instanceof Error ? error.stack : String(error));
      }
    }
    if (failed.length) {
      throw new InternalServerErrorException(`Reports were deleted, but files could not be removed for: ${failed.join(', ')}`);
    }
  }

  private formatDate(date: Date) {
    return date.toISOString().slice(0, 19).replace('T', ' ');
  }
}
