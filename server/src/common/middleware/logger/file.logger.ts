import { ConsoleLogger } from '@nestjs/common';
import type { LogLevel } from '@nestjs/common';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

type JsonLogOptions = {
  context: string;
  logLevel: LogLevel;
  writeStreamType?: 'stdout' | 'stderr';
  errorStack?: unknown;
  params?: Record<string, unknown>;
  error?: Error;
};

export class FileLogger extends ConsoleLogger {
  private readonly fileErrors = new ConsoleLogger('FileLogger');

  constructor(private readonly filePath = resolve('logs', 'server.log')) {
    super({
      json: true,
      redact: ['password', 'confirmPassword', 'newPassword', 'token', 'resetToken',
        'authorization', 'cookie', 'salt', 'password_hash', 'token_hash'],
    });
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
    appendFileSync(filePath, '', { mode: 0o600 });
  }

  protected override printAsJson(message: unknown, options: JsonLogOptions): void {
    super.printAsJson(message, options);
    const record = this.stringifyJsonLogObject(this.getJsonLogObject(message, options));
    try {
      appendFileSync(this.filePath, `${record}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      this.fileErrors.error(
        `Could not write server log file: ${this.filePath}. Console logging remains active.`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}


//  all entries go into one server.log file, distinguished by their level:

// "log" — success
// "warn" — warnings
// "error" — errors
