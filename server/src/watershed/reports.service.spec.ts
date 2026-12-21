import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ReportEntity } from '../database/entities/report.entity.js';
import { ReportsService } from './reports.service.js';
import { WatershedRepository } from './watershed.respository.js';

describe('reports persistence', () => {
  const query = {
    leftJoin: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    getCount: vi.fn().mockResolvedValue(0),
    getRawMany: vi.fn().mockResolvedValue([]),
    delete: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    execute: vi.fn(),
  };
  const repository = {
    findOneBy: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(() => query),
    manager: { transaction: vi.fn((action: (manager: { createQueryBuilder: () => typeof query }) => Promise<unknown>) =>
      action({ createQueryBuilder: () => query })) },
  };
  let service: ReportsService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        ReportsService,
        WatershedRepository,
        { provide: getRepositoryToken(ReportEntity), useValue: repository },
      ],
    }).compile();
    service = module.get(ReportsService);
  });

  beforeEach(() => vi.clearAllMocks());

  it('scopes report reads and updates to the owner', async () => {
    repository.findOneBy.mockResolvedValue(null);
    repository.update.mockResolvedValue({ affected: 0 });
    await expect(service.detail(7, 'report-id', 'user-id')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.rename(7, 'report-id', 'name')).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.findOneBy).toHaveBeenCalledWith({ public_id: 'report-id', user_id: 7 });
    expect(repository.update).toHaveBeenCalledWith({ public_id: 'report-id', user_id: 7 }, { name: 'name' });
  });

  it('limits admin visibility and preserves the email filter and pagination', async () => {
    await expect(service.adminList('admin', { page: 2, limit: 5 }, 'owner@example.com'))
      .resolves.toEqual({ reports: [], page: 2, limit: 5, total: 0, totalPages: 0 });
    expect(query.andWhere).toHaveBeenCalledWith(
      '(owner.id IS NULL OR ownerRole.name != :excludedRole)', { excludedRole: 'superadmin' },
    );
    expect(query.andWhere).toHaveBeenCalledWith('owner.email = :email', { email: 'owner@example.com' });
    expect(query.offset).toHaveBeenCalledWith(5);
    expect(query.limit).toHaveBeenCalledWith(5);
    query.andWhere.mockClear();
    await service.adminList('superadmin', { page: 1, limit: 5 });
    expect(query.andWhere).not.toHaveBeenCalled();
  });

  it('rejects a partial bulk delete within the transaction', async () => {
    query.execute.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 2 });
    await expect(service.adminDeleteMany(['first', 'second'])).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.adminDeleteMany(['first', 'second'])).resolves.toEqual({ success: true, deleted: 2 });
    expect(repository.manager.transaction).toHaveBeenCalledTimes(2);
    expect(query.where).toHaveBeenCalledWith('public_id = ANY(CAST(:ids AS uuid[]))', { ids: ['first', 'second'] });
  });
});
