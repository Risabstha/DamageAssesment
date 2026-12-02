import { Injectable, Logger } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { performance } from 'node:perf_hooks';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger(LoggerMiddleware.name);

  use(req: Request, res: Response, next: NextFunction): void {
    const started = performance.now();
    const record = (aborted: boolean) => {
      res.off('finish', finished);
      res.off('close', closed);
      const route: unknown = req.route;
      const routePath = route && typeof route === 'object' && 'path' in route && typeof route.path === 'string'
        ? route.path : '[unmatched]';
      const statusCode = res.statusCode;
      const outcome = aborted ? 'aborted' : statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warning' : 'success';
      const message = JSON.stringify({
        method: req.method,
        route: routePath,
        statusCode: aborted ? null : statusCode,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
        outcome,
      });
      if (outcome === 'error') this.logger.error(message);
      else if (outcome === 'warning' || outcome === 'aborted') this.logger.warn(message);
      else this.logger.log(message);
    };
    const finished = () => record(false);
    const closed = () => record(!res.writableFinished);
    res.once('finish', finished);
    res.once('close', closed);
    next();
  }
}

/*
   ?   LOG: successful requests
   ?   WARN: 4xx responses and interrupted requests
   ?   ERROR: 5xx responses
   ?   Includes route, status, and duration—excludes sensitive data.

   * every HTTP request is logged automatically, so services don’t need manual logs for request success or failure status.
   * But middleware can’t see every internal activity. Keep manual service logs for:
      - Background jobs
      - Detailed error causes
      - Warnings or partial failures inside a successful response
    - Those existing logs remain useful.
 */
