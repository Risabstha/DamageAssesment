import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { ReportEntity } from '../database/entities/report.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';

@Injectable()
export class DashboardRepository {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(ReportEntity) private readonly reports: Repository<ReportEntity>,
    @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
  ) {}

  async counts(role: RoleName) {
    const userQuery = this.users.createQueryBuilder('user')
      .innerJoin('user.role', 'role');
    const reportQuery = this.reports.createQueryBuilder('report')
      .leftJoin(UserEntity, 'owner', 'owner.id = report.user_id')
      .leftJoin(RoleEntity, 'ownerRole', 'ownerRole.role_id = owner.role_id');

    if (role !== 'superadmin') {
      userQuery.andWhere('role.name != :excludedRole', { excludedRole: 'superadmin' });
      reportQuery.andWhere('(owner.id IS NULL OR ownerRole.name != :excludedRole)', {
        excludedRole: 'superadmin',
      });
    }

    // const [user, detection_results, roles] = await Promise.all([
    const [user, detection_results] = await Promise.all([
      userQuery.getCount(),
      reportQuery.getCount(),
    //   this.roles.count(),
    ]);

    if (role === 'superadmin') {
      const admin = await this.users.count({ where: { role: { name: 'admin' } } });
    //   return { user, detection_results, roles, admin };
      return { user, detection_results, admin };

    }
    // return { user, detection_results, roles };
      return { user, detection_results };

  }
}