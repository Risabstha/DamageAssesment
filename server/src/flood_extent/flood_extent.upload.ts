import { CallHandler, ExecutionContext, Injectable } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { catchError, throwError } from 'rxjs';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { FloodExtentService } from './flood_extent.service.js';

export type FloodUploadRequest = AuthenticatedRequest & { floodJobId: string; floodAnalysisStarted?: boolean };

@Injectable()
export class FloodUploadInterceptor {
  constructor(private readonly service: FloodExtentService) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<FloodUploadRequest>();
    const { jobId, inputDir } = this.service.createUploadJob();
    request.floodJobId = jobId;
    const Upload = FileFieldsInterceptor(
      [
        { name: 'nir', maxCount: 1 },
        { name: 'red', maxCount: 1 },
        { name: 'green', maxCount: 1 },
        { name: 'swir', maxCount: 1 },
        { name: 'stack', maxCount: 1 },
        { name: 'aoi', maxCount: 1 },
      ],
      { dest: inputDir, limits: { fileSize: 1_000 * 1024 * 1024 } },
    );
    try {
      const result = await new Upload().intercept(context, next);
      return result.pipe(catchError((error: unknown) => {
        if (!request.floodAnalysisStarted) this.service.cleanupUploadJob(jobId);
        return throwError(() => error);
      }));
    } catch (error) {
      this.service.cleanupUploadJob(jobId);
      throw error;
    }
  }
}
