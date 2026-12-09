import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';

export interface PaginationInput { page: number; limit: number }

export class PaginationParamsPipe implements PipeTransform<unknown, PaginationInput> {
  transform(params: unknown): PaginationInput {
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

export class LimitedPaginationParamsPipe extends PaginationParamsPipe {
  transform(params: unknown): PaginationInput {
    const pagination = super.transform(params);
    if (pagination.limit > 100)
      throw new BadRequestException('Limit must be at most 100.');
    return pagination;
  }
}
