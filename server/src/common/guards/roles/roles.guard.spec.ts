import { Controller, Get, UseGuards } from '@nestjs/common';
import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../auth/auth.guard.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { Roles } from '../../decorators/roles.decorator.js';
import { RolesGuard } from './roles.guard.js';

@Controller('roles-test')
@UseGuards(AuthGuard, RolesGuard)
@Roles(['admin', 'superadmin'])
class TestController {
  @Get()
  admin() { return { success: true }; }

  @Get('settings')
  @Roles(['superadmin'])
  settings() { return { success: true }; }
}

@Controller('no-roles-test')
@UseGuards(RolesGuard)
class NoRolesController {
  @Get()
  unrestricted() { return { success: true }; }
}

describe('RolesGuard', () => {
  let app: INestApplication;
  let user: AuthenticatedRequest['user'] | undefined;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TestController, NoRolesController],
      providers: [RolesGuard],
    }).overrideGuard(AuthGuard).useValue({
      canActivate(context: ExecutionContext) {
        context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>().user = user;
        return true;
      },
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => { await app.close(); });
  beforeEach(() => { user = undefined; });

  function signIn(role: AuthenticatedRequest['user']['role']) {
    user = {
      id: 1, public_id: 'fa4bfddd-df31-4b52-aab3-bc3800952d4d',
      username: 'testuser', email: 'test@example.com', role_id: 1, role,
    };
  }

  it('rejects missing authenticated user data instead of trusting a submitted role', async () => {
    await request(app.getHttpServer()).get('/roles-test').query({ role: 'superadmin' }).expect(401);
  });

  it.each(['admin', 'superadmin'] as const)('allows %s through controller-level roles', async role => {
    signIn(role);
    await request(app.getHttpServer()).get('/roles-test').expect(200);
  });

  it('rejects an authenticated user with an insufficient role', async () => {
    signIn('user');
    await request(app.getHttpServer()).get('/roles-test').expect(403);
  });

  it('overrides controller-level roles with method-level roles', async () => {
    signIn('admin');
    await request(app.getHttpServer()).get('/roles-test/settings').expect(403);
    signIn('superadmin');
    await request(app.getHttpServer()).get('/roles-test/settings').expect(200);
  });

  it('adds no role restriction without metadata', async () => {
    await request(app.getHttpServer()).get('/no-roles-test').expect(200);
  });
});
