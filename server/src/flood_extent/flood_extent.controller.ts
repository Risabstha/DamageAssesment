import { Controller, Get, Param, Post, Res, Body, Req, UseGuards, UseInterceptors, UploadedFiles } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { FloodExtentService } from './flood_extent.service.js';
import type { UploadedFields } from './flood_extent.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';

@Controller('api/flood-extent')
export class FloodExtentController {
  constructor(private readonly service: FloodExtentService) {}

  @Post('analyze')
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'nir', maxCount: 1 },
        { name: 'red', maxCount: 1 },
        { name: 'green', maxCount: 1 },
        { name: 'swir', maxCount: 1 },
        { name: 'stack', maxCount: 1 },
        { name: 'aoi', maxCount: 1 },
      ],
      { dest: 'uploads/', limits: { fileSize: 1_000 * 1024 * 1024 } },
    ),
  )
  analyze(@UploadedFiles() files: UploadedFields, @Body('config') config: string, @Req() req: AuthenticatedRequest) {
    return this.service.analyze(config, files, req.user.id);
  }

  @Post(':jobId/recalculate')
  @UseGuards(AuthGuard)
  recalculate(@Param('jobId') jobId: string, @Body() config: unknown, @Req() req: AuthenticatedRequest) {
    return this.service.recalculate(jobId, config, req.user.id);
  }

  @Get('results/:jobId/:revision/:name')
  getRevisionResult(@Param('jobId') jobId: string, @Param('revision') revision: string, @Param('name') name: string, @Res() res: Response) {
    return this.sendResult(jobId, name, res, revision);
  }

  @Get('results/:jobId/:name')
  getResult(@Param('jobId') jobId: string, @Param('name') name: string, @Res() res: Response) {
    return this.sendResult(jobId, name, res);
  }

  private sendResult(jobId: string, name: string, res: Response, revision?: string) {
    const file = this.service.serveResult(jobId, name, revision);
    const contentType = name.endsWith('.geojson') ? 'application/geo+json'
      : name.endsWith('.zip') ? 'application/zip'
        : name.endsWith('.png') ? 'image/png' : 'image/tiff';
    res.setHeader('Content-Type', contentType);
    res.sendFile(file);
  }
}