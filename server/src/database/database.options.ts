import type { DataSourceOptions } from 'typeorm';
import { ReportEntity } from './entities/report.entity.js';
import { SessionEntity } from './entities/session.entity.js';
import { UserEntity } from './entities/user.entity.js';
import { RoleEntity } from './entities/role.entity.js';
import { EmailVerificationTokenEntity } from './entities/email-verification-token.entity.js';
import { FloodExtentEntity } from './entities/flood_extent.entity.js';
import { DhmHydrologyStation } from './entities/dhm_hydrology_station.entity.js';
import { CreateAccountsAndReports1796011200000 } from './migrations/1796011200000-create-accounts-and-reports.js';
import { CreateRoles1796012400000 } from './migrations/1796012400000-create-roles.js';
import { AddPasswordVersion1796016000000 } from './migrations/1796016000000-add-password-version.js';
import { RemoveUsernameUniqueness1796016600000 } from './migrations/1796016600000-remove-username-uniqueness.js';
import { RemovePasswordVersion1796017200000 } from './migrations/1796017200000-remove-password-version.js';
import { AddUserPublicId1796017800000 } from './migrations/1796017800000-add-user-public-id.js';
import { AddEmailVerification1796018400000 } from './migrations/1796018400000-add-email-verification.js';
import { AddReportPublicId1796019000000 } from './migrations/1796019000000-add-report-public-id.js';
import { AllowAnonymousReports1796019600000 } from './migrations/1796019600000-allow-anonymous-reports.js';
import { CreatedAndUpdatedTimestamp1680000000000 } from './migrations/created-and-updated-timestamp.js';
import { CreateFloodExtents1796020200000 } from './migrations/1796020200000-create-flood-extents.js';
import { AllowLongFloodImagePaths1796020800000 } from './migrations/1796020800000-allow-long-flood-image-paths.js';
import { AddFloodPreviewUrl1796021400000 } from './migrations/1796021400000-add-flood-preview-url.js';
import { AddFloodInputSources1796022000000 } from './migrations/1796022000000-add-flood-input-sources.js';
import { StoreFloodOutputPaths1796022600000 } from './migrations/1796022600000-store-flood-output-paths.js';
import { RemoveHydrologyObservationsFromStations1798352400000 } from './migrations/1798352400000-remove-hydrology-observations-from-stations.js';
import { addElevationToHydrologyStations1798352400000 } from './migrations/add-elevation.js';



//? On startup, TypeORM connects to the database and checks its migration-history table (usually named migrations) 
//  to see which migrations have run. 
//? It runs any that are missing from that history.

export function databaseOptions(env: NodeJS.ProcessEnv): Extract<DataSourceOptions, { type: 'postgres' }> {
  for (const key of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
    if (!env[key]) throw new Error(`Missing PostgreSQL configuration: ${key}.`);
  }
  const port = Number(env.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be an integer between 1 and 65535.');
  }
  return {
    type: 'postgres',
    host: env.DB_HOST,
    port,
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    entities: [UserEntity, SessionEntity, ReportEntity, RoleEntity, EmailVerificationTokenEntity, FloodExtentEntity, DhmHydrologyStation],
    migrations: [
      CreateAccountsAndReports1796011200000,
      CreateRoles1796012400000,
      AddPasswordVersion1796016000000,
      RemoveUsernameUniqueness1796016600000,
      RemovePasswordVersion1796017200000,
      AddUserPublicId1796017800000,
      AddEmailVerification1796018400000,
      AddReportPublicId1796019000000,
      AllowAnonymousReports1796019600000,
      CreatedAndUpdatedTimestamp1680000000000,
      CreateFloodExtents1796020200000,
      AllowLongFloodImagePaths1796020800000,
      AddFloodPreviewUrl1796021400000,
      AddFloodInputSources1796022000000,
      StoreFloodOutputPaths1796022600000,
      RemoveHydrologyObservationsFromStations1798352400000,
      addElevationToHydrologyStations1798352400000
    ],
    migrationsRun: true,          //* migrations auto-run when the server connects to PostgreSQL
    synchronize: false,
    connectTimeoutMS: 5000,
  };
}
