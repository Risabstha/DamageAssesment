import { Injectable } from '@nestjs/common';
import type { RoleName } from '../database/entities/role.entity.js';
import { DashboardRepository } from './dashboard.repository.js';

@Injectable()
export class DashboardService {
  constructor(private readonly dashboard: DashboardRepository) {}

  counts(role: RoleName) {
    return this.dashboard.counts(role);
  }
}
