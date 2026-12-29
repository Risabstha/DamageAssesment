import { BadRequestException, Logger } from '@nestjs/common';
import { AnalysisService } from './analysis.service.js';
import type { LayerProcessResult } from './layer-process.service.js';


//! "layer-process.worker.ts" calculates the layers and sends the results back.

process.once('message', ({ geometry }: { geometry: unknown }) => {
  let response: LayerProcessResult;
  try {
    const analysis = new AnalysisService();
    response = { type: 'result', layers: analysis.mapLayers(analysis.validate(geometry)) };
  } catch (error) {
    if (error instanceof BadRequestException) {
      response = { type: 'invalid', message: error.message };
    } else {
      Logger.error('Map layer process failed', error instanceof Error ? error.stack : String(error));
      response = { type: 'error' };
    }
  }
  if (!process.send) throw new Error('Map layer process requires an IPC channel.');
  process.send(response, (error) => {
    if (error) {
      Logger.error('Could not send map layers', error.stack);
      process.exitCode = 1;
    }
    process.disconnect();
  });
});
