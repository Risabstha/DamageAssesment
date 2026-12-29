import { BadRequestException, Injectable, InternalServerErrorException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { fork } from 'node:child_process';
import type { AnalysisService } from './analysis.service.js';

//! "layer-process.service.ts" starts the helper process and sends it the report geometry.

export type LayerProcessResult =
  | { type: 'result'; layers: ReturnType<AnalysisService['mapLayers']> }
  | { type: 'invalid'; message: string }
  | { type: 'error' };

@Injectable()
export class LayerProcessService {
  private readonly logger = new Logger(LayerProcessService.name);
  private pending = 0;
  private tail: Promise<void> = Promise.resolve();

  async mapLayers(geometry: unknown): Promise<ReturnType<AnalysisService['mapLayers']>> {
    if (this.pending >= 20) throw new ServiceUnavailableException('Too many map layer requests. Please try again.');
    this.pending++;
    const request = this.tail.then(() => this.run(geometry));
    this.tail = request.then(() => undefined, () => undefined);
    try {
      return await request;
    } finally {
      this.pending--;
    }
  }

  private run(geometry: unknown): Promise<ReturnType<AnalysisService['mapLayers']>> {
    return new Promise((resolve, reject) => {
      const child = fork(new URL('./layer-process.worker.js', import.meta.url), [], { execArgv: [] });
      child.once('error', (error) => {
        this.logger.error('Map layer process failed', error.stack);
        reject(new InternalServerErrorException('Could not load map layers.'));
      });
      child.once('exit', (code, signal) => {
        reject(new InternalServerErrorException(`Map layer process exited before responding (code: ${code}, signal: ${signal}).`));
      });
      child.once('message', (message: LayerProcessResult) => {
        if (message.type === 'result') resolve(message.layers);
        else if (message.type === 'invalid') reject(new BadRequestException(message.message));
        else reject(new InternalServerErrorException('Could not load map layers.'));
      });
      child.send({ geometry }, (error) => {
        if (error) {
          this.logger.error('Could not send geometry to map layer process', error.stack);
          child.kill();
          reject(new InternalServerErrorException('Could not load map layers.'));
        }
      });
    });
  }
}
