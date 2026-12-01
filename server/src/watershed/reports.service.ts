import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReportEntity } from '../database/entities/report.entity.js';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(ReportEntity) private readonly reports: Repository<ReportEntity>,
  ) {}

  async save(userId: number, name: string, geometry: unknown, results: unknown, area: number) {
    const report = await this.reports.save({
      user_id: userId, name, geometry, results, area_km2: area,
    });
    return report.id;
  }

  async history(userId: number, page: number, limit: number) {
    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(page) || page < 1 ||
        !Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(offset)) {
      throw new BadRequestException('Page and limit must be positive safe integers with a valid offset.');
    }
    const [reports, total] = await this.reports.findAndCount({
      where: { user_id: userId },
      select: { id: true, name: true, area_km2: true, created_at: true },
      order: { id: 'DESC' },
      skip: offset,
      take: limit,
    });
    return {
      reports: reports.map((report) => ({
        id: report.id,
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

  async detail(userId: number, id: number, userPublicId: string) {
    const report = await this.reports.findOneBy({ id, user_id: userId });
    if (!report) throw new NotFoundException('Report not found.');
    return {
      id: report.id,
      user_public_id: userPublicId,
      name: report.name || `Report #${report.id}`,
      geometry: report.geometry,
      results: report.results,
      area_km2: report.area_km2,
      created_at: this.createdAt(report),
    };
  }

  async geometry(userId: number, id: number) {
    const report = await this.reports.findOne({ where: { id, user_id: userId }, select: { id: true, geometry: true } });
    if (!report) throw new NotFoundException('Report not found.');
    return report.geometry;
  }

  async delete(userId: number, id: number) {
    const result = await this.reports.delete({ id, user_id: userId });
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true };
  }

  async rename(userId: number, id: number, name: string) {
    const result = await this.reports.update({ id, user_id: userId }, { name });
    if (!result.affected) throw new NotFoundException('Report not found.');
    return { success: true, name: name || `Report #${id}` };
  }

  private createdAt(report: ReportEntity) {
    return report.created_at.toISOString().slice(0, 19).replace('T', ' ');
  }
}
