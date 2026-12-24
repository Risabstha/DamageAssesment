import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import { DeleteIdsPipe } from '../common/pipes/delete-ids.pipe.js';

export class RenameFloodReportPipe implements PipeTransform<
  unknown,
  { name: string }
> {
  transform(body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      !('name' in body) ||
      typeof body.name !== 'string' ||
      !body.name.trim() ||
      body.name.trim().length > 200
    ) {
      throw new BadRequestException(
        'Report name must be between 1 and 200 characters.',
      );
    }
    if (body.name.trim().length < 4 || body.name.trim().length > 48)
      throw new BadRequestException(
        'Report name must be between 4 and 48 characters.',
      );
    return { name: body.name.trim() };
  }
}

export class DeleteFloodReportsPipe extends DeleteIdsPipe {
  constructor() {
    super('report');
  }
}

export class FloodConfigJsonPipe implements PipeTransform<unknown, object> {
  transform(value: unknown): object {
    if (typeof value !== 'string') {
      throw new BadRequestException('body.config must be a JSON string');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new BadRequestException('body.config must be a JSON string');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestException('body.config must be a JSON object');
    }
    return parsed;
  }
}
