import {
  Controller,
  Get,
  Param,
  Post,
  Res,
  Body,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  ParseUUIDPipe,
  ValidationPipe,
  Put,
  Delete,
  Query,
  Header,
} from '@nestjs/common';
import type { Response } from 'express';
import { FloodExtentService } from './flood_extent.service.js';
import type { UploadedFields } from './flood_extent.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { FloodUploadInterceptor } from './flood_extent.upload.js';
import type { FloodUploadRequest } from './flood_extent.upload.js';
import { AnalyzeFloodDto, FloodThresholdDto } from './dto/analyze-flood.dto.js';
import { DeleteFloodReportsPipe, FloodConfigJsonPipe, RenameFloodReportPipe } from './flood_extent.pipes.js';
import { FloodExtentReportService } from './flood_extent_report.service.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { LimitedPaginationParamsPipe } from '../common/pipes/pagination.pipes.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { UserEmailPipe } from '../user/user.pipes.js';

@Controller('api/flood-extent')
export class FloodExtentController {
  constructor(
    private readonly service: FloodExtentService,
    private readonly reports: FloodExtentReportService,
  ) {}

  //--------------------------------------------------------
  //? user Endpoint
  //--------------------------------------------------------

  @Get('history/:page/:limit')
  @UseGuards(AuthGuard)
  @Header('Cache-Control', 'private, no-store')
  history(
    @Req() req: AuthenticatedRequest,
    @Param(LimitedPaginationParamsPipe) pagination: PaginationInput,
  ) {
    return this.reports.list(req.user.id, pagination);
  }

  @Get('report/:jobId')
  @UseGuards(AuthGuard)
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() req: AuthenticatedRequest,
    @Param('jobId', new ParseUUIDPipe({ version: '4' })) jobId: string,
  ) {
    return this.reports.detail(req.user.id, jobId);
  }

  //? Endpoint to analyze flood extent based on uploaded files and configuration
  //? @UploadedFiles() files: UploadedFields -> Extracts uploaded files from the request.
  //? @Body('config') extracts and validates the multipart config field.
  @Post('analyze')
  @UseGuards(AuthGuard)
  @UseInterceptors(FloodUploadInterceptor) //* The interceptor handles uploaded files before the controller method executes.
  analyze(
    @UploadedFiles() files: UploadedFields,
    @Body(
      'config',
      new FloodConfigJsonPipe(),
      new ValidationPipe({ transform: true, expectedType: AnalyzeFloodDto }),
    )
    config: AnalyzeFloodDto,
    @Req() req: FloodUploadRequest,
  ) {
    /* config   
    ? mode : Stack - muli-band image,  band - seperate band image
      {
        "index": "NDWI",                    //* spectral index to compute, e.g., NDWI, NDVI, MNDWI, NDWI_GAO
        "mode": "stack",                    //* either "stack" or "bands" - stack means using a single multi-band file with bandMap specifying the bands, bands means providing separate files for each band
        "bandMap": { "green": 2, "nir": 4 },
        "threshold": 0.1,
        "minPixels": 20
        } 
     */
    req.floodAnalysisStarted = true;
    return this.service.analyze(config, files, req.user.id, req.floodJobId); //* geoJson of flood-extent is stored in db table and the result files are saved in the upload directory.
  }

  //? Endpoint to recalculate flood extent for an existing job with new configuration - minimum pixels and threshold can be updated
  @Post(':jobId/recalculate')
  @UseGuards(AuthGuard)
  recalculate(
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        expectedType: FloodThresholdDto,
      }),
    )
    config: FloodThresholdDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.recalculate(jobId, config, req.user.id);
  }

  //? jobId - publicId of the flood analysis job
  @Put('report/:jobId/rename')
  @UseGuards(AuthGuard)
  update(
    @Param('jobId', new ParseUUIDPipe({ version: '4' })) jobId: string,
    @Body(RenameFloodReportPipe) { name }: { name: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.reports.rename(req.user.id, jobId, name);
  }

  //? jobId - publicId of the flood analysis job
  @Delete('report/:jobId')
  @UseGuards(AuthGuard)
  delete(
    @Param('jobId', new ParseUUIDPipe({ version: '4' })) jobId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.reports.delete(req.user.id, jobId);
  }

  //--------------------------------------------------------
  //? admin/superadmin Endpoint
  //--------------------------------------------------------
  @Get('admin/reports/:page/:limit')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['admin', 'superadmin'])
  adminReports(
    @Req() req: AuthenticatedRequest,
    @Param(LimitedPaginationParamsPipe) pagination: PaginationInput,
  ) {
    return this.reports.adminList(req.user.role, pagination);
  }

  @Get('admin/reports/by-email/:page/:limit')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['admin', 'superadmin'])
  adminReportsByEmail(
    @Req() req: AuthenticatedRequest,
    @Param(LimitedPaginationParamsPipe) pagination: PaginationInput,
    @Query('email', UserEmailPipe) email: string,
  ) {
    return this.reports.adminList(req.user.role, pagination, email);
  }

  @Get('admin/report/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['admin', 'superadmin'])
  adminDetail(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.reports.adminDetail(req.user.role, id);
  }

  @Put('admin/report/:id/rename')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['superadmin'])
  adminRename(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body(RenameFloodReportPipe) { name }: { name: string },
  ) {
    return this.reports.adminRename(id, name);
  }

  @Delete('admin/reports/all')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['superadmin'])
  adminDeleteAll() {
    return this.reports.adminDeleteAll();
  }

  @Delete('admin/reports/many')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['superadmin'])
  adminDeleteMany(@Body(DeleteFloodReportsPipe) ids: string[]) {
    return this.reports.adminDeleteMany(ids);
  }
}

//? Controller to handle flood extent result retrieval and serving uploaded files
@Controller(['api/flood-extent/results', 'uploads'])
@UseGuards(AuthGuard)
export class FloodResultController {
  constructor(private readonly service: FloodExtentService) {}

  //? Endpoint to retrieve a specific revision of the flood extent result
  @Get(':jobId/:revision/:name')
  getRevisionResult(
    @Param('jobId') jobId: string,
    @Param('revision') revision: string,
    @Param('name') name: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.sendResult(jobId, name, req.user, res, revision);
  }

  //? Endpoint to retrieve the latest flood extent result for a job
  @Get(':jobId/:name')
  getResult(
    @Param('jobId') jobId: string,
    @Param('name') name: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.sendResult(jobId, name, req.user, res);
  }

  private async sendResult(
    jobId: string,
    name: string,
    user: AuthenticatedRequest['user'],
    res: Response,
    revision?: string,
  ) {
    const file = await this.service.serveResult(jobId, name, user.id, revision, user.role);
    const contentType = name.endsWith('.geojson')
      ? 'application/geo+json'
      : name.endsWith('.zip')
        ? 'application/zip'
        : name.endsWith('.png')
          ? 'image/png'
          : 'image/tiff';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  }
}
