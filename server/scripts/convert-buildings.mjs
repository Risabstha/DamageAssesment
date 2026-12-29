// Converts Nepal-building-footprint.parquet into a spatially indexed FlatGeobuf, which GDAL can query.
// Run again whenever the parquet file changes: pnpm buildings:convert
// With --if-missing (used before starting the server) an existing .fgb is kept and failures don't stop startup.
import { existsSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

//*  wherever else you run the app, such as Docker, the data folder needs the new .fgb file., if .fgb file exists ( it will directly use .fgb) */
const dataDir = resolve(process.env.WATERSHED_DATA_DIR || process.env.DATA_PATH || '../../upload/DamageAssesment/data');
const source = join(dataDir, 'buildings', 'Nepal-building-footprint.parquet');
const target = join(dataDir, 'buildings', 'Nepal-building-footprint.fgb');
const temporary = join(dataDir, 'buildings', 'Nepal-building-footprint.tmp.fgb');
const literal = (value) => `'${value.replaceAll("'", "''")}'`;

async function convert() {
  if (!existsSync(source)) throw new Error(`Building dataset not found: ${source}`);
  rmSync(temporary, { force: true });

  const { DuckDBInstance } = await import('@duckdb/node-api');
  const connection = await (await DuckDBInstance.create()).connect();
  await connection.run('INSTALL spatial; LOAD spatial;');
  await connection.run('SET geometry_always_xy = true');
  console.log(`Converting ${source} (this takes several minutes)...`);
  await connection.run(`
    COPY (SELECT height, geometry FROM read_parquet(${literal(source)}))
    TO ${literal(temporary)} WITH (FORMAT GDAL, DRIVER 'FlatGeobuf', SRS 'EPSG:4326')
  `);
  renameSync(temporary, target);
  console.log(`Created ${target}`);
}

const ifMissing = process.argv.includes('--if-missing');
if (!ifMissing || !existsSync(target)) {
  try {
    await convert();
  } catch (error) {
    if (!ifMissing) throw error;
    console.warn(`Could not create ${target}; building results will be unavailable. ${error.message}`);
  }
}
