import { Type } from 'class-transformer';
import { IsInt, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';

const IsCurrency = (): PropertyDecorator =>
  Matches(/^[A-Z]{3}$/, { message: '$property must be a three-letter ISO 4217 code' });
const IsIdempotencyKey = (): PropertyDecorator =>
  Matches(/^[\w.:-]{8,100}$/, { message: '$property must be 8 to 100 letters, digits or . _ : -' });

export class MoneyDto {
  // int64 arrives as a string, because a JavaScript number cannot hold every value.
  @Matches(/^[1-9]\d{0,18}$/, { message: '$property must be a positive whole number' })
  readonly amountMinor!: string;

  @IsCurrency()
  readonly currency!: string;
}

export class CreateWalletDto {
  @IsString() @Length(1, 100)
  readonly ownerId!: string;

  @IsCurrency()
  readonly currency!: string;
}

export class GetWalletDto {
  @IsUUID()
  readonly walletId!: string;
}

abstract class MoveMoneyDto {
  @IsIdempotencyKey()
  readonly idempotencyKey!: string;

  @ValidateNested() @Type(() => MoneyDto)
  readonly amount!: MoneyDto;
}

export class WalletMovementDto extends MoveMoneyDto {
  @IsUUID()
  readonly walletId!: string;
}

export class TransferDto extends MoveMoneyDto {
  @IsUUID()
  readonly fromWalletId!: string;

  @IsUUID()
  readonly toWalletId!: string;
}

export class ListEntriesDto extends GetWalletDto {
  /** 0 is what proto3 sends for "not set". */
  @IsInt() @Min(0) @Max(100)
  readonly pageSize!: number;

  @IsString() @Length(0, 100)
  readonly pageToken!: string;
}
