import { ConsoleLogger } from '@nestjs/common';
import { mkdirSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileLogger } from './file.logger.js';

describe('FileLogger', () => {
  let directory: string;
  let file: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'server-log-test-'));
    file = join(directory, 'server.log');
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    unlinkSync(file);
    rmdirSync(directory);
  });

  it('appends success, warning and error records without overwriting logs on restart', () => {
    const first = new FileLogger(file);
    first.log('Request completed.', 'LoggerMiddleware');
    first.warn('Request rejected.', 'LoggerMiddleware');
    const second = new FileLogger(file);
    second.error('Operation failed.', 'Error: test stack', 'AnalysisService');
    const records = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(records).toMatchObject([
      { level: 'log', message: 'Request completed.', context: 'LoggerMiddleware', timestamp: expect.any(Number) },
      { level: 'warn', message: 'Request rejected.', context: 'LoggerMiddleware' },
      { level: 'error', message: 'Operation failed.', stack: 'Error: test stack', context: 'AnalysisService' },
    ]);
  });

  it('redacts sensitive structured values in file and console logs', () => {
    const output = vi.spyOn(process.stdout, 'write');
    const logger = new FileLogger(file);
    logger.log({ message: 'Test', password: 'private-password', nested: { token: 'private-token' } }, 'Test');
    const content = readFileSync(file, 'utf8');
    expect(content).toContain('[REDACTED]');
    expect(content).not.toContain('private-password');
    expect(content).not.toContain('private-token');
    expect(output.mock.calls[0][0]).not.toContain('private-password');
  });

  it('reports file write errors without recursion or interrupting console logging', () => {
    const output = vi.spyOn(process.stdout, 'write');
    const logger = new FileLogger(file);
    unlinkSync(file);
    rmdirSync(directory);
    const failure = vi.spyOn(ConsoleLogger.prototype, 'error');
    try {
      expect(() => logger.log('Still visible in the console.', 'Test')).not.toThrow();
      expect(failure).toHaveBeenCalledWith(
        expect.stringContaining('Could not write server log file'),
        expect.stringContaining('ENOENT'),
      );
      expect(output).toHaveBeenCalled();
    } finally {
      mkdirSync(directory);
      writeFileSync(file, '');
    }
  });
});
