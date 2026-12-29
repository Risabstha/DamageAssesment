import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type DeepPartial } from 'typeorm';
import { DhmHydrologyStation } from '../database/entities/dhm_hydrology_station.entity.js';

@Injectable()
export class StationRepository {
  constructor(
    @InjectRepository(DhmHydrologyStation)
    private readonly stations: Repository<DhmHydrologyStation>,
  ) {}

  findAll() {
    return this.stations.find({ order: { station_id: 'ASC' } });
  }

  findByStationId(stationId: number) {
    return this.stations.findOneBy({ station_id: stationId });
  }

  //* create() only builds the entity in memory; save() inserts it into PostgreSQL.
  async insert(station: DeepPartial<DhmHydrologyStation>) {
    try {
      return await this.stations.save(this.stations.create(station));
    } catch (error) {
      //* 23505: PostgreSQL unique violation
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new ConflictException(
          'A station with this station_id already exists.',
        );
      }
      throw error;
    }
  }

  insertMany(stations: DeepPartial<DhmHydrologyStation>[]) {
    return this.stations.save(
      stations.map((station) => this.stations.create(station)),
    );
  }

  async update(stationId: number, changes: Partial<DhmHydrologyStation>) {
    const result = await this.stations.update({ station_id: stationId }, changes);
    return Boolean(result.affected);
  }

  async delete(stationId: number) {
    const result = await this.stations.delete({ station_id: stationId });
    return Boolean(result.affected);
  }

  //* Deletes inside a transaction: if beforeCommit throws, PostgreSQL rolls back.
  async deleteMany(
    stationIds: number[],
    beforeCommit: (deleted: number) => Promise<void>,
  ) {
    await this.stations.manager.transaction(async (manager) => {
      const result = await manager
        .getRepository(DhmHydrologyStation)
        .delete({ station_id: In(stationIds) });
      await beforeCommit(result.affected ?? 0);
    });
  }
}
