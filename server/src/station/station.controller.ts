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


import { Controller, Get, Header } from '@nestjs/common';
import { StationService } from './station.service.js';

@Controller('api/station')
export class StationController {
  constructor(private readonly stations: StationService) {}

  @Get('hydrology-stations')
  @Header('Cache-Control', 'no-store')
  stationsData() {
    return this.stations.getStations();
  }
}