# Built-in exception handling vs custom filters

Suppose your service throws:
    throw new UnauthorizedException('Please sign in.');


> By default, NestJS returns something similar to:
    {
        "message": "Please sign in.",
        "error": "Unauthorized",
        "statusCode": 401
    }


> But suppose you want every API error to follow your own format:
    {
        "success": false,
        "statusCode": 401,
        "message": "Please sign in.",
        "timestamp": "2026-12-02T10:00:00.000Z",
        "path": "/api/users/profile"
    }

This is where a custom Exception Filter becomes useful.


==========================================================

## Exception Filter

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';

import type { Request, Response } from 'express';
                                                                
                                                                //* @Catch() - This catches all exceptions, including unexpected errors.
@Catch(HttpException)                                           //* This tells NestJS that this filter handles exceptions of type HttpException and its subclasses.
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {        //* ArgumentsHost provides access to the execution context, It allows you to retrieve the request and response objects
    const ctx = host.switchToHttp();                            //* This switches to the HTTP context

    const response = ctx.getResponse<Response>();               //* These give you the Express request and response objects.
    const request = ctx.getRequest<Request>();

    const status = exception.getStatus();                       //* Retrieves the HTTP status code from the exception.

    const exceptionResponse = exception.getResponse();

    const message =
      typeof exceptionResponse === 'string'
        ? exceptionResponse
        : exceptionResponse;

    response.status(status).json({                              //* This sends the formatted error response to the client.
      success: false,
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}



## Register it globally in main.ts

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.useGlobalFilters(new HttpExceptionFilter());

  await app.listen(3000);
}

bootstrap();

> NestJS use this format automatically after defining in main.ts