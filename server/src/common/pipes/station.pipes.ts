import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import type { DhmHydrologyStation } from '../../database/entities/dhm_hydrology_station.entity.js';

export type CreateStationInput = {
  station_id: number;
  elevation?: number;
};

export type StationMetadataFields = Pick<
  DhmHydrologyStation,
  'station_name' | 'river_name' | 'latitude' | 'longitude' | 'elevation' | 'district' | 'description'
>;

export type UpdateStationInput = Partial<StationMetadataFields>;
export type StationStatusInput = { is_active: boolean };

export class StationStatusFilterPipe implements PipeTransform<unknown, boolean> {
  transform(value: unknown): boolean {
    if (value !== 'active' && value !== 'inactive') {
      throw new BadRequestException('Station status must be active or inactive.');
    }
    return value === 'active';
  }
}

export class StationIdPipe implements PipeTransform<number, number> {
  transform(value: number): number {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new BadRequestException('Station ID must be a positive integer.');
    }
    return value;
  }
}

export class StationSearchPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
  console.log('Search value:', value);

    if (typeof value !== 'string' || !value.trim() || value.trim().length > 255) {
      throw new BadRequestException('Search must be 1 to 255 characters.');
    }
    return value.trim();
  }
}

export class DeleteStationsPipe implements PipeTransform<unknown, number[]> {
  transform(body: unknown): number[] {
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        !('ids' in body) || !Array.isArray(body.ids) || !body.ids.length) {
      throw new BadRequestException('Provide a non-empty array of station IDs.');
    }
    const ids: number[] = [];
    const seen = new Set<number>();
    for (const id of body.ids) {
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
        throw new BadRequestException('Each station ID must be a positive 32-bit integer.');
      }
      if (seen.has(id)) throw new BadRequestException('Station IDs must be unique.');
      seen.add(id);
      ids.push(id);
    }
    return ids;
  }
}

//* Hydrology Station Pipes (DHM)
export class CreateStationPipe implements PipeTransform<unknown, CreateStationInput> {
  //* Station_id must be a positive integer
  transform(input: unknown): CreateStationInput {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !('station_id' in input) ||
      typeof input.station_id !== 'number' || !Number.isSafeInteger(input.station_id) ||
      input.station_id < 1) {
      throw new BadRequestException('station_id must be a positive integer.');
    }
    if ('elevation' in input) {
      console.log(input.elevation)
      if (typeof input.elevation !== 'number'  || !Number.isFinite(input.elevation) || input.elevation < 1) {
        throw new BadRequestException('elevation must be a positive finite number.');
      }
      return { station_id: input.station_id, elevation: input.elevation };
    }
    return { station_id: input.station_id };
  }
}

export class UpdateStationPipe implements PipeTransform<unknown, UpdateStationInput> {
  transform(input: unknown): UpdateStationInput {
    //* Validate that the input is a non-array object representing station metadata
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('A station metadata object is required.');
    }
    const body = input as Record<string, unknown>;
    const allowed = new Set([
      'station_name', 'river_name', 'latitude', 'longitude', 'elevation', 'district', 'description',
    ]);
    if (Object.keys(body).some(key => !allowed.has(key))) {
      throw new BadRequestException('Station metadata contains unsupported fields.');
    }

    const metadata: UpdateStationInput = {};
    if ('station_name' in body) {
      if (typeof body.station_name !== 'string' || !body.station_name.trim() ||
        body.station_name.trim().length > 255) {
        throw new BadRequestException('station_name must be 1 to 255 characters.');
      }
      metadata.station_name = body.station_name.trim();
    }
    for (const field of ['latitude', 'longitude', 'elevation'] as const) {
      if (!(field in body)) continue;
      const value = body[field];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new BadRequestException(`${field} must be a finite number.`);
      }
      if (field === 'latitude' && (value < -90 || value > 90)) {
        throw new BadRequestException('latitude must be between -90 and 90.');
      }
      if (field === 'longitude' && (value < -180 || value > 180)) {
        throw new BadRequestException('longitude must be between -180 and 180.');
      }
      metadata[field] = value;
    }
    const nullableFields = [
      ['river_name', 255],
      ['district', 100],
      ['description', Number.MAX_SAFE_INTEGER],
    ] as const;
    for (const [field, maxLength] of nullableFields) {
      if (!(field in body)) continue;
      const value = body[field];
      if (value !== null && typeof value !== 'string') {
        throw new BadRequestException(`${field} must be text or null.`);
      }
      const text = typeof value === 'string' ? value.trim() : null;
      if (text && text.length > maxLength) {
        throw new BadRequestException(`${field} is too long.`);
      }
      metadata[field] = text;
    }
    if (Object.keys(metadata).length === 0) {
      throw new BadRequestException('At least one station metadata field is required.');
    }
    return metadata;
  }
}

export class StationStatusPipe implements PipeTransform<unknown, StationStatusInput> {
  transform(input: unknown): StationStatusInput {
    if (!input || typeof input !== 'object' || !('is_active' in input) ||
      typeof input.is_active !== 'boolean' || Object.keys(input).length !== 1) {
      throw new BadRequestException('Body must contain only a boolean is_active field.');
    }
    return { is_active: input.is_active };
  }
}
