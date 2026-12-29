import { BadRequestException, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { LayerProcessService } from './layer-process.service.js';

const { fork } = vi.hoisted(() => ({ fork: vi.fn() }));
vi.mock('node:child_process', () => ({ fork }));

class Child extends EventEmitter {
  send = vi.fn((_message: unknown, callback: (error: Error | null) => void) => callback(null));
  kill = vi.fn();
}

describe('saved report layer process', () => {
  let service: LayerProcessService;
  const children: Child[] = [];

  beforeEach(() => {
    children.length = 0;
    fork.mockReset().mockImplementation(() => {
      const child = new Child();
      children.push(child);
      return child;
    });
    service = new LayerProcessService();
  });

  it('passes geometry to a child and queues other requests until it responds', async () => {
    const first = service.mapLayers({ id: 1 });
    const second = service.mapLayers({ id: 2 });
    await Promise.resolve();
    expect(children).toHaveLength(1);
    expect(children[0].send).toHaveBeenCalledWith({ geometry: { id: 1 } }, expect.any(Function));
    const layers = { buildings: { error: 'buildings failed' }, wards: { error: 'wards failed' } };
    children[0].emit('message', { type: 'result', layers });
    await expect(first).resolves.toEqual(layers);
    await vi.waitFor(() => expect(children).toHaveLength(2));
    expect(children[1].send).toHaveBeenCalledWith({ geometry: { id: 2 } }, expect.any(Function));
    children[1].emit('message', { type: 'result', layers });
    await expect(second).resolves.toEqual(layers);
  });

  it('surfaces invalid geometry and continues the queue after a process exits', async () => {
    const first = service.mapLayers(null);
    const second = service.mapLayers({});
    const third = service.mapLayers({});
    const firstResult = expect(first).rejects.toBeInstanceOf(BadRequestException);
    const secondResult = expect(second).rejects.toBeInstanceOf(InternalServerErrorException);
    await Promise.resolve();
    children[0].emit('message', { type: 'invalid', message: 'Geometry must be a polygon.' });
    await firstResult;
    await vi.waitFor(() => expect(children).toHaveLength(2));
    children[1].emit('exit', 1, null);
    await secondResult;
    await vi.waitFor(() => expect(children).toHaveLength(3));
    children[2].emit('message', { type: 'result', layers: {} });
    await expect(third).resolves.toEqual({});
  });

  it('rejects requests beyond the bounded queue', async () => {
    const pending = Array.from({ length: 20 }, () => service.mapLayers({}));
    await expect(service.mapLayers({})).rejects.toBeInstanceOf(ServiceUnavailableException);
    for (let index = 0; index < pending.length; index++) {
      await vi.waitFor(() => expect(children).toHaveLength(index + 1));
      children[index].emit('message', { type: 'result', layers: {} });
      await pending[index];
    }
  });
});
