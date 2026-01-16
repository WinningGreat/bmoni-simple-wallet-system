import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { Wallet } from '../../wallet/entities/wallet.entity';
import { LedgerDirection } from '../../common/types';

@Entity('ledger_entries')
@Index(['walletId'])
@Index(['transactionReference'])
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  walletId: string;

  @ManyToOne(() => Wallet)
  wallet: Wallet;

  @Column({ type: 'bigint' })
  amount: number;

  @Column({
    type: 'enum',
    enum: LedgerDirection,
  })
  direction: LedgerDirection;

  @Column({ type: 'varchar', length: 255 })
  transactionReference: string;

  @CreateDateColumn()
  createdAt: Date;
}
