import { Controller } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import { RequireScope } from '../../common/api-key.guard';
import { CurrentClient } from '../../common/current-client';
import { MoveMoneyService } from '../application/move-money.service';
import { WalletsService } from '../application/wallets.service';
import { CreateWalletDto, GetWalletDto, ListEntriesDto, TransferDto, WalletMovementDto } from './wallet.dto';
import {
  decodePageToken,
  listEntriesMessage,
  ListEntriesMessage,
  postTransactionMessage,
  PostTransactionMessage,
  toMoney,
  walletMessage,
  WalletMessage,
} from './wallet.messages';

const SERVICE = 'WalletService';
const DEFAULT_PAGE_SIZE = 50;

/** Translates between gRPC and the use cases. No rules live here. */
@Controller()
export class WalletController {
  constructor(
    private readonly wallets: WalletsService,
    private readonly money: MoveMoneyService,
  ) {}

  @GrpcMethod(SERVICE)
  @RequireScope('wallet:write')
  async createWallet(@Payload() { ownerId, currency }: CreateWalletDto): Promise<WalletMessage> {
    return walletMessage(await this.wallets.open(ownerId, currency));
  }

  @GrpcMethod(SERVICE)
  @RequireScope('wallet:read')
  async getWallet(@Payload() { walletId }: GetWalletDto): Promise<WalletMessage> {
    return walletMessage(await this.wallets.get(walletId));
  }

  @GrpcMethod(SERVICE)
  @RequireScope('wallet:write')
  async deposit(@Payload() request: WalletMovementDto, @CurrentClient() clientId: string): Promise<PostTransactionMessage> {
    return postTransactionMessage(await this.money.deposit(walletCommand(request, clientId)));
  }

  @GrpcMethod(SERVICE)
  @RequireScope('wallet:write')
  async withdraw(@Payload() request: WalletMovementDto, @CurrentClient() clientId: string): Promise<PostTransactionMessage> {
    return postTransactionMessage(await this.money.withdraw(walletCommand(request, clientId)));
  }

  @GrpcMethod(SERVICE)
  @RequireScope('wallet:write')
  async transfer(@Payload() request: TransferDto, @CurrentClient() clientId: string): Promise<PostTransactionMessage> {
    const { idempotencyKey, fromWalletId, toWalletId, amount } = request;
    return postTransactionMessage(
      await this.money.transfer({ clientId, idempotencyKey, fromWalletId, toWalletId, amount: toMoney(amount) }),
    );
  }

  @GrpcMethod(SERVICE)
  @RequireScope('wallet:read')
  async listEntries(@Payload() { walletId, pageSize, pageToken }: ListEntriesDto): Promise<ListEntriesMessage> {
    return listEntriesMessage(
      await this.wallets.listEntries({
        walletId,
        limit: pageSize || DEFAULT_PAGE_SIZE,
        ...(pageToken ? { olderThanId: decodePageToken(pageToken) } : {}),
      }),
    );
  }
}

function walletCommand({ idempotencyKey, walletId, amount }: WalletMovementDto, clientId: string) {
  return { clientId, idempotencyKey, walletId, amount: toMoney(amount) };
}
