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
import { Controller, Get, Header, Sse } from '@nestjs/common';
import { StationService } from './station.service.js';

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