import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import { PaginationParamsPipe } from '../common/pipes/pagination.pipes.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { DeleteIdsPipe } from '../common/pipes/delete-ids.pipe.js';

export interface AnalysisInput {
  name: string;
  boundary: unknown;
}
export type HistoryInput = PaginationInput;
export interface RenameInput {
  name: string;
}

function reportName(value: string, optional: boolean): string {
  const name = value.trim();
  if ((!optional || name.length > 0) && (name.length < 4 || name.length > 48))
    throw new BadRequestException(
      'Report name must be between 4 and 48 characters.',
    );
  return name;
}

export class AnalysisInputPipe implements PipeTransform<
  unknown,
  AnalysisInput
> {
  transform(body: unknown): AnalysisInput {
    if (!body || typeof body !== 'object')
      throw new BadRequestException('Missing request body.');
    if ('name' in body && typeof body.name !== 'string')
      throw new BadRequestException('Report name must be a string.');
    return {
      name:
        'name' in body && typeof body.name === 'string'
          ? reportName(body.name, true)
          : '',
      boundary:
        'geometries' in body
          ? body.geometries
          : 'geometry' in body
            ? body.geometry
            : undefined,
    };
  }
}

export class HistoryParamsPipe extends PaginationParamsPipe {}

export class DeleteReportsPipe extends DeleteIdsPipe {
  constructor() {
    super('report');
  }
}

export class RenameReportPipe implements PipeTransform<unknown, RenameInput> {
  transform(body: unknown, req: any): RenameInput {
    if (
      !body ||
      typeof body !== 'object' ||
      !('name' in body) ||
      typeof body.name !== 'string'
    )
      throw new BadRequestException('A report name is required.');
    if (body.name.trim().length < 4 || body.name.trim().length > 48)
      throw new BadRequestException(
        'Report name must be between 4 and 48 characters.',
      );
    return { name: reportName(body.name, false) };
    //  return { name: reportName(body.name.trim().slice(0, 200)) };
  }
}
