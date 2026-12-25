import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Min,
  ValidateNested,
  validateSync,
} from 'class-validator';

export const SCOPES = ['wallet:read', 'wallet:write'] as const;
export type Scope = (typeof SCOPES)[number];

export class ApiClient {
  @IsString() @IsNotEmpty()
  readonly id!: string;

  /** SHA-256 of the key. The key itself never reaches the configuration. */
  @Matches(/^[0-9a-f]{64}$/)
  readonly keySha256!: string;

  @IsArray() @ArrayNotEmpty() @IsIn(SCOPES, { each: true })
  readonly scopes!: readonly Scope[];
}

export class Environment {
  @IsString() @IsNotEmpty()
  readonly DATABASE_URL!: string;

  @IsString() @IsNotEmpty()
  readonly RABBITMQ_URL!: string;

  @IsString() @IsNotEmpty()
  readonly GRPC_URL: string = '0.0.0.0:50051';

  @Type(() => Number) @IsInt() @Min(1)
  readonly DATABASE_POOL_SIZE: number = 10;

  @Transform(({ value }) => value !== 'false') @IsBoolean()
  readonly OUTBOX_RELAY_ENABLED: boolean = true;

  @Transform(({ value }) => plainToInstance(ApiClient, JSON.parse(String(value)) as unknown[]))
  @IsArray() @ArrayNotEmpty() @ValidateNested({ each: true })
  readonly API_CLIENTS!: readonly ApiClient[];
}

/** The service refuses to start on a bad configuration, rather than failing on the first request. */
export function validateEnvironment(raw: Record<string, unknown>): Environment {
  const environment = plainToInstance(Environment, raw, { exposeDefaultValues: true });
  const problems = validateSync(environment, { forbidUnknownValues: true });
  if (problems.length > 0) {
    // Names only: the values include credentials.
    throw new Error(`Invalid configuration: ${problems.map((problem) => problem.property).join(', ')}`);
  }
  return environment;
}
