import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { DashboardService } from './dashboard.service.js';

@Controller('api/admin/dashboard')
@UseGuards(AuthGuard, RolesGuard)
@Roles(['admin', 'superadmin'])
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('counts')
  counts(@Req() req: AuthenticatedRequest) {
    return this.dashboard.counts(req.user.role);
  }
}
