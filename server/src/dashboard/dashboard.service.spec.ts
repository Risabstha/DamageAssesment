import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DashboardService } from './dashboard.service.js';
import { DashboardRepository } from './dashboard.repository.js';
import { UserEntity } from '../database/entities/user.entity.js';
import { ReportEntity } from '../database/entities/report.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';

describe('DashboardService', () => {
  const userQuery = {
    innerJoin: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount: vi.fn(),
  };
  const reportQuery = {
    leftJoin: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount: vi.fn(),
  };
  const users = { createQueryBuilder: vi.fn().mockReturnValue(userQuery), count: vi.fn() };
  const reports = { createQueryBuilder: vi.fn().mockReturnValue(reportQuery) };
  const roles = { count: vi.fn() };
  let service: DashboardService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        DashboardService,
        DashboardRepository,
        { provide: getRepositoryToken(UserEntity), useValue: users },
        { provide: getRepositoryToken(ReportEntity), useValue: reports },
        { provide: getRepositoryToken(RoleEntity), useValue: roles },
      ],
    }).compile();
    service = module.get(DashboardService);
  });

  it('limits admin counts and includes unowned reports', async () => {
    userQuery.getCount.mockResolvedValue(2);
    reportQuery.getCount.mockResolvedValue(3);
    roles.count.mockResolvedValue(3);

    await expect(service.counts('admin')).resolves.toEqual({
      user: 2, detection_results: 3, roles: 3,
    });
    expect(userQuery.andWhere).toHaveBeenCalledWith(
      'role.name != :excludedRole', { excludedRole: 'superadmin' },
    );
    expect(reportQuery.andWhere).toHaveBeenCalledWith(
      '(owner.id IS NULL OR ownerRole.name != :excludedRole)', { excludedRole: 'superadmin' },
    );
    expect(users.count).not.toHaveBeenCalled();
  });

  it('counts all records and admin accounts for superadmins, including empty tables', async () => {
    userQuery.getCount.mockResolvedValue(0);
    reportQuery.getCount.mockResolvedValue(0);
    roles.count.mockResolvedValue(0);
    users.count.mockResolvedValue(0);

    await expect(service.counts('superadmin')).resolves.toEqual({
      user: 0, detection_results: 0, roles: 0, admin: 0,
    });
    expect(userQuery.andWhere).not.toHaveBeenCalled();
    expect(reportQuery.andWhere).not.toHaveBeenCalled();
    expect(users.count).toHaveBeenCalledWith({ where: { role: { name: 'admin' } } });
  });

  it('propagates database failures', async () => {
    const error = new Error('Database unavailable');
    userQuery.getCount.mockRejectedValue(error);
    reportQuery.getCount.mockResolvedValue(0);
    roles.count.mockResolvedValue(0);
    await expect(service.counts('admin')).rejects.toBe(error);
  });
});
