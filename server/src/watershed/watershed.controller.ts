import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { LimitedPaginationParamsPipe } from '../common/pipes/pagination.pipes.js';
import { UserEmailPipe } from '../user/user.pipes.js';
import { AnalysisService } from './analysis.service.js';
import { LayerProcessService } from './layer-process.service.js';
import { UploadService } from './upload.service.js';
import { RiverStreamsService } from './river-streams.service.js';
import { ReportsService } from './reports.service.js';
import {
  AnalysisInputPipe,
  DeleteReportsPipe,
  HistoryParamsPipe,
  RenameReportPipe,
} from './report.pipes.js';
import type {
  AnalysisInput,
  HistoryInput,
  RenameInput,
} from './report.pipes.js';

@Controller('api/watershed')
export class WatershedController {
  constructor(
    private readonly analysis: AnalysisService,
    private readonly upload: UploadService,
    private readonly auth: AuthService,
    private readonly riverStreams: RiverStreamsService,
    private readonly reports: ReportsService,
    private readonly layerProcess: LayerProcessService,
  ) {}

  //? bbox here is the bounding box of viewport in the format [west, south, east, north]
  @Get('river-streams')
  streams(@Query('bbox') bbox: unknown) {
    //* bbox=80.05,26.35,88.20,30.47 ==> [min_lon, min_lat, max_lon, max_lat]
    return this.riverStreams.getStreams(bbox);
  }

  @Post('river-streams/buffer') //* request data by body
  streamsBuffer(@Body() body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('stream_ids' in body) ||
      !('distance' in body)
    )
      throw new BadRequestException(
        'Provide river stream IDs and a buffer distance.',
      );
    return this.riverStreams.getBuffers(body.stream_ids, body.distance);
  }

  @Get('river-streams/:id/buffer') //* request id and buffer distance by param and query respectively
  streamBuffer(
    @Param('id', ParseIntPipe) id: number,
    @Query('distance') distance: unknown,
  ) {
    return this.riverStreams.getBuffer(id, distance);
  }

  //? This NestJS server also uses Multer through NestJS’s FileInterceptor:
  @Post('analyze')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  async analyze(
    @Body(AnalysisInputPipe) body: AnalysisInput,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    const boundaries = file
      ? this.upload.parse(file)
      : this.analysis.validateBoundaries(body.boundary);
    const geometry = this.analysis.intersection(boundaries); //* Gets geoJson with "geometry" (contains the co-ordinates) and "name" (contains the name of file) properties
    const { results, layers } = this.analysis.analyze(geometry);
    const geojson = {
      ...(JSON.parse(geometry.toJSON()) as {
        type: string;
        coordinates: unknown[];
      }),
      metadata: {
        source: process.env.GEOJSON_METADATA_SOURCE,
        data_provider: process.env.GEOJSON_METADATA_DATA_PROVIDER,
        description: process.env.GEOJSON_METADATA_DESCRIPTION,
        methodology: process.env.GEOJSON_METADATA_METHODOLOGY,
      },
    };
    const user = await this.auth.current(req);
    const report = await this.reports.save(
      user?.id ?? null,
      body.name,
      geojson,
      results,
      results.area_km2,
    );
    return {
      success: true,
      report_id: user ? report.id : null, //* for anonymous users, the response sends report_id: null, even though the saved database record has an ID.
      report_public_id: user ? report.public_id : null,
      geometry: geojson,
      results, //* contains : lulc,  buildings, wards, lulc_overlay
      layers, //* buildings footprint + 30000 building warning  if true
    };
  }

  /*
  ? The client sends the GeoJSON or zipped shapefile to POST /api/watershed/boundary. The server validates and converts it into geometries,
    * Uploading a file sends it to /boundary. The server converts it to geometry and returns it to the client.
    * Now the client has both geometries. Nothing has been analyzed yet.
    * Click Analyze Polygon to get the analysis results for the selected geometries.
  */
  @Post('boundary')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  boundary(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Upload a boundary file.');
    return {
      geometries: this.upload
        .parse(file)
        .map((geometry) => JSON.parse(geometry.toJSON()) as unknown),
    };
  }

  @Get('history/:page/:limit')
  @UseGuards(AuthGuard)
  history(
    @Req() req: AuthenticatedRequest,
    @Param(HistoryParamsPipe) { page, limit }: HistoryInput,
  ) {
    return this.reports.history(req.user.id, page, limit);
  }

  /*
   ! In WatershedPage.tsx ->  getSavedReport:
    * The client waits for /report/:id, then displays the saved geometry and results.
    * It starts /report/:id/layers afterward, showing a loading state until the layers arrive.
  */
  //? Gets the details of a specific report by its ID - Geometry, lulc, wards details (area, ward_no., muncipality), building and its type + count, population_count, lulc overlay image
  @Get('report/:id')
  @UseGuards(AuthGuard)
  detail(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.reports.detail(req.user.id, id, req.user.public_id);
  }

  //? Building footprints and ward boundaries are not stored with reports; they are read again from the datasets.
  @Get('report/:id/layers')
  @UseGuards(AuthGuard)
  async layers(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const geometry = await this.reports.geometry(req.user.id, id); //* user's id  &&  report id
    return this.layerProcess.mapLayers(geometry);             //* using seperate helper process for layer analysis - so, it doesn't block the main thread
  }

  @Delete('report/:id')
  @UseGuards(AuthGuard)
  delete(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.reports.delete(req.user.id, id);
  }

  @Post('report/:id/rename')
  @UseGuards(AuthGuard)
  rename(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body(RenameReportPipe) { name }: RenameInput,
  ) {
    return this.reports.rename(req.user.id, id, name);
  }

  //? Admin & Superadmin endpoints
  @Get('admin/reports/:page/:limit')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['admin', 'superadmin'])
  adminReports(
    @Req() req: AuthenticatedRequest,
    @Param(LimitedPaginationParamsPipe) pagination: HistoryInput,
  ) {
    return this.reports.adminList(req.user.role, pagination);
  }

  @Get('admin/reports/by-email/:page/:limit')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['admin', 'superadmin'])
  adminReportsByEmail(
    @Req() req: AuthenticatedRequest,
    @Param(LimitedPaginationParamsPipe) pagination: HistoryInput,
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

  @Delete('admin/reports/many')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['superadmin'])
  async adminDeleteMany(@Body(DeleteReportsPipe) ids: string[]) {
    return this.reports.adminDeleteMany(ids);
  }

  //? Not used right Now
  @Delete('admin/reports/all')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['superadmin'])
  async adminDeleteAll() {
    return this.reports.adminDeleteAll();
  }

  @Post('admin/report/:id/rename')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['superadmin'])
  adminRename(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body(RenameReportPipe) { name }: RenameInput,
  ) {
    return this.reports.adminRename(id, name);
  }
}
