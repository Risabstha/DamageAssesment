// import { Controller, Get, Header } from '@nestjs/common';
// import { StationService } from './station.service.js';

// @Controller('api/station')
// export class StationController {
//   constructor(private readonly stations: StationService) {}

//   @Get('hydrology-stations')
//   @Header('Cache-Control', 'no-store')
//   stationsData() {
//     return this.stations.getStations();
//   }
// }

//? Nest Js has inbuild support for Server-Sent Events (SSE) using the @Sse() decorator
import { Body, Controller, Delete, Get, Header, Param, ParseIntPipe, Patch, Post, Query, Sse, UseGuards } from '@nestjs/common';
import { StationService } from './station.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { LimitedPaginationParamsPipe } from '../common/pipes/pagination.pipes.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { CreateStationPipe, DeleteStationsPipe, StationIdPipe, StationSearchPipe, StationStatusFilterPipe, StationStatusPipe, UpdateStationPipe } from '../common/pipes/station.pipes.js';
import type { CreateStationInput, StationStatusInput, UpdateStationInput } from '../common/pipes/station.pipes.js';

@Controller('api/station')
export class StationController {
  constructor(private readonly stations: StationService) {}

  @Sse('hydrology-stations/stream')       //* Registers a GET endpoint that keeps the connection open so the server can send events whenever new data is available.
  @Header('X-Accel-Buffering', 'no')      //* Tells an Nginx reverse proxy not to buffer the response. Without this, Nginx may collect several events before forwarding them, delaying live updates.
  stationStream() {
    return this.stations.streamStations();
  }

  @Get('hydrology-stations')
  @Header('Cache-Control', 'no-store')
  stationsData() {
    return this.stations.getStations();
  }
}

@Controller('api/stations')
@UseGuards(AuthGuard, RolesGuard)
@Roles(['admin', 'superadmin'])
export class StationManagementController {
  constructor(private readonly stations: StationService) {}

  @Header('Cache-Control', 'no-store')
  @Get()
  listStations() {
    return this.stations.listStationConfigurations();
  }

  @Header('Cache-Control', 'no-store')
  @Get('search/:page/:limit')
  searchStations(
    @Param(LimitedPaginationParamsPipe) pagination: PaginationInput,
    @Query('q', StationSearchPipe) query: string,       //* query parameter 'q' is validated and trimmed by StationSearchPipe : Search by station name or, station id
  ) {
    return this.stations.searchStationConfigurationsPage(pagination, query);
  }

  @Header('Cache-Control', 'no-store')
  @Get('status/:status/:page/:limit')
  listStationsByStatus(
    @Param(LimitedPaginationParamsPipe) pagination: PaginationInput,
    @Param('status', StationStatusFilterPipe) isActive: boolean,
  ) {
    return this.stations.listStationConfigurationsByStatusPage(pagination, isActive);
  }

  @Header('Cache-Control', 'no-store')
  @Get(':page/:limit')
  listStationsPage(@Param(LimitedPaginationParamsPipe) pagination: PaginationInput) {
    return this.stations.listStationConfigurationsPage(pagination);
  }

  @Header('Cache-Control', 'no-store')      //* sets the HTTP response header: "Cache-Control: no-store" tells browsers and intermediate caches not to store the response.
  @Post()
  addStation(@Body(CreateStationPipe) input: CreateStationInput) {    //* pipes removes any unsupported fields from the request body
    return this.stations.addNewStation(input);
  }

  //? PATCH updates only the attributes provided in the request.
  //? PUT replaces the entire resource with the supplied representation.
  @Header('Cache-Control', 'no-store')
  @Patch(':id')                           //* station_id must be provided
  updateStation(@Param('id', ParseIntPipe, StationIdPipe) id: number, @Body(UpdateStationPipe) input: UpdateStationInput) {     //* param 'id' must be a positive integer (StationIdPipe) and input is validated by UpdateStationPipe 
    return this.stations.updateStation(id, input);
  }

  //* when station is deactivated: doens't remove it from the system, it only marks it as inactive. and User cannot view that station
  @Header('Cache-Control', 'no-store')
  @Patch(':id/status')
  setStationStatus(
    @Param('id', ParseIntPipe, StationIdPipe) id: number,
    @Body(StationStatusPipe) input: StationStatusInput,
  ) {
    return this.stations.setStationStatus(id, input);
  }

  @Header('Cache-Control', 'no-store')
  @Delete('many')
  deleteStations(@Body(DeleteStationsPipe) ids: number[]) {
    return this.stations.deleteStations(ids);
  }

  @Header('Cache-Control', 'no-store')
  @Delete(':id')
  deleteStation(@Param('id', ParseIntPipe, StationIdPipe) id: number) {
    return this.stations.deleteStation(id);
  }
}