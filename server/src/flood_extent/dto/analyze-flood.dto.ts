import { IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export type FloodIndex = 'NDVI' | 'NDWI' | 'MNDWI' | 'NDWI_GAO';

export class AnalyzeFloodDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  name?: string;

  @IsIn(['NDVI', 'NDWI', 'MNDWI', 'NDWI_GAO'])
  index: FloodIndex;

  /** 'bands' = one file per role (nir, red...) | 'stack' = single multi-band tif */
  @IsIn(['bands', 'stack'])
  mode: 'bands' | 'stack';

  /** stack mode only: which band number (1-based) plays each role, e.g. { nir: 4, red: 1 } */
  @IsOptional()
  @IsObject()
  bandMap?: Record<string, number>;

  /** -1..1 */
  @IsNumber()
  @Min(-1)
  @Max(1)
  threshold: number;

  /** remove water patches smaller than this many pixels */
  @IsInt()
  @Min(0)
  minPixels: number;
}