import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';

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
