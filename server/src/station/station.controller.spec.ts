import { of } from 'rxjs';
import { StationController } from './station.controller.js';
import { StationService } from './station.service.js';

describe('StationController', () => {
  let controller: StationController;

  let service: StationService;
  beforeEach(() => {
    service = new StationService();
    controller = new StationController(service);
  });

  it('returns the station event stream', () => {
    const event = { type: 'stations', data: { stations: [] } };
    const stream = vi.spyOn(service, 'streamStations').mockReturnValue(of(event));
    const received = vi.fn();
    controller.stationStream().subscribe(received);
    expect(stream).toHaveBeenCalledOnce();
    expect(received).toHaveBeenCalledWith(event);
  });
});
