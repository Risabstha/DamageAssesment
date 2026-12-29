import { of } from 'rxjs';
import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { CreateStationPipe, UpdateStationPipe } from '../common/pipes/station.pipes.js';
import { StationController, StationManagementController } from './station.controller.js';
import { StationService } from './station.service.js';

describe('StationController', () => {
  let controller: StationController;
  let service: StationService;
  let managementMethods: {
    listStationConfigurations: ReturnType<typeof vi.fn>;
    addNewStation: ReturnType<typeof vi.fn>;
    updateStation: ReturnType<typeof vi.fn>;
    setStationStatus: ReturnType<typeof vi.fn>;
    deleteStation: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    managementMethods = {
      listStationConfigurations: vi.fn(async () => []),
      addNewStation: vi.fn(),
      updateStation: vi.fn(),
      setStationStatus: vi.fn(),
      deleteStation: vi.fn(),
    };
    service = {
      streamStations: vi.fn(),
      ...managementMethods,
    } as unknown as StationService;
    controller = new StationController(service);
  });

  describe('StationManagementController request validation', () => {
    let app: INestApplication;
    let user: AuthenticatedRequest['user'] | undefined;
    const service = {
      listStationConfigurationsPage: vi.fn(),
      searchStationConfigurationsPage: vi.fn(),
      listStationConfigurationsByStatusPage: vi.fn(),
      addNewStation: vi.fn().mockResolvedValue({}),
      updateStation: vi.fn().mockResolvedValue({}),
      setStationStatus: vi.fn().mockResolvedValue({}),
      deleteStation: vi.fn().mockResolvedValue({}),
      deleteStations: vi.fn().mockResolvedValue({ success: true, deleted: 2 }),
    };

    beforeAll(async () => {
      const module = await Test.createTestingModule({
        controllers: [StationManagementController],
        providers: [RolesGuard, { provide: StationService, useValue: service }],
      }).overrideGuard(AuthGuard).useValue({
        canActivate(context: ExecutionContext) {
          if (!user) throw new UnauthorizedException();
          context.switchToHttp().getRequest<AuthenticatedRequest>().user = user;
          return true;
        },
      }).compile();
      app = module.createNestApplication();
      await app.init();
    });

    afterAll(async () => { await app.close(); });
    beforeEach(() => {
      vi.clearAllMocks();
      user = { id: 1, public_id: 'id', username: 'admin', email: 'admin@example.com', role_id: 2, role: 'admin' };
    });

    it('serves administrator station pagination and rejects invalid parameters', async () => {
      const result = {
        stations: [{ station_id: 1, river_bed_elevation: 1200 }],
        page: 2, limit: 1, total: 3, totalPages: 3,
      };
      service.listStationConfigurationsPage.mockResolvedValue(result);
      const response = await request(app.getHttpServer()).get('/api/stations/2/1').expect(200);
      expect(response.body).toEqual(result);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(service.listStationConfigurationsPage).toHaveBeenCalledWith({ page: 2, limit: 1 });

      for (const [page, limit] of [['0', '10'], ['1', '0'], ['1.5', '10'], ['1', '101'], ['9007199254740992', '1'], ['9007199254740991', '100']]) {
        await request(app.getHttpServer()).get(`/api/stations/${page}/${limit}`).expect(400);
      }
      expect(service.listStationConfigurationsPage).toHaveBeenCalledOnce();

      user = undefined;
      await request(app.getHttpServer()).get('/api/stations/1/10').expect(401);
      user = { id: 1, public_id: 'id', username: 'user', email: 'user@example.com', role_id: 1, role: 'user' };
      await request(app.getHttpServer()).get('/api/stations/1/10').expect(403);
    });

    it('validates and delegates paginated station searches', async () => {
      const result = { stations: [{ station_id: 9001 }], page: 1, limit: 10, total: 1, totalPages: 1 };
      service.searchStationConfigurationsPage.mockResolvedValue(result);
      const response = await request(app.getHttpServer())
        .get('/api/stations/search/1/10').query({ q: '  Station  ' }).expect(200);
      expect(response.body).toEqual(result);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(service.searchStationConfigurationsPage).toHaveBeenCalledWith({ page: 1, limit: 10 }, 'Station');
      for (const q of ['', '   ', 'x'.repeat(256)]) {
        await request(app.getHttpServer()).get('/api/stations/search/1/10').query({ q }).expect(400);
      }
      await request(app.getHttpServer()).get('/api/stations/search/0/10').query({ q: 'x' }).expect(400);
      expect(service.searchStationConfigurationsPage).toHaveBeenCalledOnce();
      user = undefined;
      await request(app.getHttpServer()).get('/api/stations/search/1/10').query({ q: 'x' }).expect(401);
      user = { id: 1, public_id: 'id', username: 'user', email: 'user@example.com', role_id: 1, role: 'user' };
      await request(app.getHttpServer()).get('/api/stations/search/1/10').query({ q: 'x' }).expect(403);
    });

    it('validates status filtering and pagination and restricts it to administrators', async () => {
      const result = { stations: [{ station_id: 9001, is_active: true }], page: 1, limit: 10, total: 1, totalPages: 1 };
      service.listStationConfigurationsByStatusPage.mockResolvedValue(result);
      const response = await request(app.getHttpServer()).get('/api/stations/status/active/1/10').expect(200);
      expect(response.body).toEqual(result);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(service.listStationConfigurationsByStatusPage).toHaveBeenLastCalledWith({ page: 1, limit: 10 }, true);
      await request(app.getHttpServer()).get('/api/stations/status/inactive/2/5').expect(200);
      expect(service.listStationConfigurationsByStatusPage).toHaveBeenLastCalledWith({ page: 2, limit: 5 }, false);
      for (const path of ['enabled/1/10', 'true/1/10', 'ACTIVE/1/10', 'active/0/10', 'inactive/1/101']) {
        await request(app.getHttpServer()).get(`/api/stations/status/${path}`).expect(400);
      }
      user = undefined;
      await request(app.getHttpServer()).get('/api/stations/status/active/1/10').expect(401);
      user = { id: 1, public_id: 'id', username: 'user', email: 'user@example.com', role_id: 1, role: 'user' };
      await request(app.getHttpServer()).get('/api/stations/status/active/1/10').expect(403);
      expect(service.listStationConfigurationsByStatusPage).toHaveBeenCalledTimes(2);
    });

    it('validates bulk station IDs and restricts deletion to administrators', async () => {
      for (const body of [{}, { ids: [] }, { ids: [1, 1] }, { ids: [1, '2'] }, { ids: [0] }, { ids: [1.5] }, { ids: [2147483648] }, { ids: [Number.MAX_SAFE_INTEGER + 1] }]) {
        await request(app.getHttpServer()).delete('/api/stations/many').send(body).expect(400);
      }
      expect(service.deleteStations).not.toHaveBeenCalled();
      const response = await request(app.getHttpServer()).delete('/api/stations/many').send({ ids: [9001, 9002] }).expect(200);
      expect(response.body).toEqual({ success: true, deleted: 2 });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(service.deleteStations).toHaveBeenCalledWith([9001, 9002]);
      user = undefined;
      await request(app.getHttpServer()).delete('/api/stations/many').send({ ids: [9001] }).expect(401);
      user = { id: 1, public_id: 'id', username: 'user', email: 'user@example.com', role_id: 1, role: 'user' };
      await request(app.getHttpServer()).delete('/api/stations/many').send({ ids: [9001] }).expect(403);
      expect(service.deleteStations).toHaveBeenCalledOnce();
    });

    it('validates creation and preserves the existing treatment of extra fields', async () => {
      for (const body of [{}, { station_id: '9001' }, { station_id: 0 }, { station_id: 9001, elevation: null }]) {
        await request(app.getHttpServer()).post('/api/stations').send(body).expect(400);
      }
      expect(service.addNewStation).not.toHaveBeenCalled();
      await request(app.getHttpServer()).post('/api/stations')
        .send({ station_id: 9001, elevation: 0, station_name: 'Ignored' }).expect(201);
      expect(service.addNewStation).toHaveBeenCalledWith({ station_id: 9001, elevation: 0 });
    });

    it('validates and normalizes metadata before calling the service', async () => {
      for (const body of [{}, { station_id: 1 }, { elevation: '12' }, { latitude: 91 }, { longitude: -181 }, { station_name: '  ' }]) {
        await request(app.getHttpServer()).patch('/api/stations/9001').send(body).expect(400);
      }
      expect(service.updateStation).not.toHaveBeenCalled();
      await request(app.getHttpServer()).patch('/api/stations/9001')
        .send({ station_name: '  Name  ', river_name: '  River  ', description: null, elevation: 0 }).expect(200);
      expect(service.updateStation).toHaveBeenCalledWith(9001, {
        station_name: 'Name', river_name: 'River', description: null, elevation: 0,
      });
    });

    it('validates station IDs and status before calling the service', async () => {
      for (const id of ['0', '-1', '1.2', '9007199254740992']) {
        await request(app.getHttpServer()).patch(`/api/stations/${id}`).send({ elevation: 1 }).expect(400);
        await request(app.getHttpServer()).patch(`/api/stations/${id}/status`).send({ is_active: true }).expect(400);
        await request(app.getHttpServer()).delete(`/api/stations/${id}`).expect(400);
      }
      for (const body of [{}, { is_active: 'true' }, { is_active: true, extra: 1 }]) {
        await request(app.getHttpServer()).patch('/api/stations/9001/status').send(body).expect(400);
      }
      expect(service.updateStation).not.toHaveBeenCalled();
      expect(service.setStationStatus).not.toHaveBeenCalled();
      expect(service.deleteStation).not.toHaveBeenCalled();
      await request(app.getHttpServer()).patch('/api/stations/9001/status').send({ is_active: false }).expect(200);
      expect(service.setStationStatus).toHaveBeenCalledWith(9001, { is_active: false });
    });

    it('retains the administrator-only access restriction', async () => {
      user = undefined;
      await request(app.getHttpServer()).post('/api/stations').send({ station_id: 1 }).expect(401);
      user = { id: 1, public_id: 'id', username: 'user', email: 'user@example.com', role_id: 1, role: 'user' };
      await request(app.getHttpServer()).patch('/api/stations/1').send({ elevation: 1 }).expect(403);
      expect(service.addNewStation).not.toHaveBeenCalled();
      expect(service.updateStation).not.toHaveBeenCalled();
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejects non-finite elevation %s', elevation => {
      expect(() => new CreateStationPipe().transform({ station_id: 1, elevation })).toThrow();
      expect(() => new UpdateStationPipe().transform({ elevation })).toThrow();
    });
  });

  it('returns the station event stream', () => {
    const event = { type: 'stations', data: { stations: [] } };
    const stream = vi.spyOn(service, 'streamStations').mockReturnValue(of(event));
    const received = vi.fn();
    controller.stationStream().subscribe(received);
    expect(stream).toHaveBeenCalledOnce();
    expect(received).toHaveBeenCalledWith(event);
  });

  it('delegates station management operations to the service', async () => {
    const management = new StationManagementController(service);
    const body = { station_id: 9001, station_name: 'New Station' };

    await management.listStations();
    await management.addStation(body);
    await management.updateStation(9001, body);
    await management.setStationStatus(9001, { is_active: false });
    await management.deleteStation(9001);

    expect(managementMethods.listStationConfigurations).toHaveBeenCalledOnce();
    expect(managementMethods.addNewStation).toHaveBeenCalledWith(body);
    expect(managementMethods.updateStation).toHaveBeenCalledWith(9001, body);
    expect(managementMethods.setStationStatus).toHaveBeenCalledWith(9001, { is_active: false });
    expect(managementMethods.deleteStation).toHaveBeenCalledWith(9001);
  });
});
