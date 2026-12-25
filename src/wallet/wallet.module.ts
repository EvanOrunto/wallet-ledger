import { Module } from '@nestjs/common';
import { MoveMoneyService } from './application/move-money.service';
import { LedgerAudit, LedgerUnitOfWork, WalletStore } from './application/ports';
import { WalletsService } from './application/wallets.service';
import { PostgresLedgerAudit } from './infrastructure/postgres-ledger.audit';
import { PostgresUnitOfWork } from './infrastructure/postgres-unit-of-work';
import { PostgresWalletStore } from './infrastructure/postgres-wallet.store';
import { WalletController } from './presentation/wallet.controller';

@Module({
  controllers: [WalletController],
  providers: [
    MoveMoneyService,
    WalletsService,
    { provide: LedgerUnitOfWork, useClass: PostgresUnitOfWork },
    { provide: WalletStore, useClass: PostgresWalletStore },
    { provide: LedgerAudit, useClass: PostgresLedgerAudit },
  ],
})
export class WalletModule {}
