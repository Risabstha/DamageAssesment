import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';

export interface AnalysisInput { name: string; boundary: unknown }
export interface HistoryInput { page: number; limit: number }
export interface RenameInput { name: string }

function reportName(value: string, optional: boolean): string {
  const name = value.trim();
  if ((!optional || name.length > 0) && (name.length < 4 || name.length > 48))
    throw new BadRequestException('Report name must be between 4 and 48 characters.');
  return name;
}

export class AnalysisInputPipe implements PipeTransform<unknown, AnalysisInput> {
  transform(body: unknown): AnalysisInput {
    if (!body || typeof body !== 'object') throw new BadRequestException('Missing request body.');
    if ('name' in body && typeof body.name !== 'string')
      throw new BadRequestException('Report name must be a string.');
    return {
      name: 'name' in body && typeof body.name === 'string' ? reportName(body.name, true) : '',
      boundary: 'geometries' in body ? body.geometries : 'geometry' in body ? body.geometry : undefined,
    };
  }
}

export class HistoryParamsPipe implements PipeTransform<unknown, HistoryInput> {
  transform(params: unknown): HistoryInput {
    if (!params || typeof params !== 'object' ||
        !('page' in params) || typeof params.page !== 'string' || !/^-?\d+$/.test(params.page) ||
        !('limit' in params) || typeof params.limit !== 'string' || !/^-?\d+$/.test(params.limit))
      throw new BadRequestException('Validation failed (numeric string is expected)');
    const page = Number(params.page);
    const limit = Number(params.limit);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 ||
        !Number.isSafeInteger((page - 1) * limit))
      throw new BadRequestException('Page and limit must be positive safe integers with a valid offset.');
    return { page, limit };
  }
}

export class RenameReportPipe implements PipeTransform<unknown, RenameInput> {
  transform(body: unknown): RenameInput {
    if (!body || typeof body !== 'object' || !('name' in body) || typeof body.name !== 'string')
      throw new BadRequestException('A report name is required.');
    return { name: reportName(body.name, false) };
    //  return { name: reportName(body.name.trim().slice(0, 200)) };
  }
}
