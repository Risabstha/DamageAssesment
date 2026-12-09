import { BadRequestException, ParseUUIDPipe } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';

export class DeleteIdsPipe implements PipeTransform<unknown, Promise<string[]>> {
  private readonly uuid = new ParseUUIDPipe({ version: '4' });

  constructor(private readonly kind: string) {}

  async transform(body: unknown): Promise<string[]> {
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        !('ids' in body) || !Array.isArray(body.ids) || body.ids.length === 0)
      throw new BadRequestException(`Provide a non-empty array of ${this.kind} IDs.`);
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const id of body.ids) {
      if (typeof id !== 'string')
        throw new BadRequestException(`Each ${this.kind} ID must be a UUID.`);
      await this.uuid.transform(id, { type: 'body' });
      const normalized = id.toLowerCase();
      if (seen.has(normalized))
        throw new BadRequestException(`${this.kind[0].toUpperCase()}${this.kind.slice(1)} IDs must be unique.`);
      seen.add(normalized);
      ids.push(normalized);
    }
    return ids;
  }
}
