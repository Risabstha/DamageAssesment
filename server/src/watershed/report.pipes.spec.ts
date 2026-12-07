import { BadRequestException } from '@nestjs/common';
import { AnalysisInputPipe, RenameReportPipe } from './report.pipes.js';

describe('report name validation', () => {
  const analysis = new AnalysisInputPipe();
  const rename = new RenameReportPipe();

  it.each([4, 48])('accepts and trims a name of %i characters', length => {
    const name = 'a'.repeat(length);
    expect(rename.transform({ name: `  ${name}  ` })).toEqual({ name });
    expect(analysis.transform({ name: `  ${name}  ` }).name).toBe(name);
  });

  it.each(['abc', 'a'.repeat(49), '  abc  '])('rejects invalid name %j', name => {
    expect(() => rename.transform({ name })).toThrow(BadRequestException);
    expect(() => analysis.transform({ name })).toThrow(BadRequestException);
  });

  it('allows an omitted analysis name but requires a rename', () => {
    expect(analysis.transform({}).name).toBe('');
    expect(analysis.transform({ name: '   ' }).name).toBe('');
    expect(() => analysis.transform({ name: 123 })).toThrow(BadRequestException);
    expect(() => rename.transform({ name: '   ' })).toThrow(BadRequestException);
    expect(() => rename.transform({})).toThrow(BadRequestException);
  });
});
