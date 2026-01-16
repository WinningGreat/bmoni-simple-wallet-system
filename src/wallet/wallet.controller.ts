import {
  Controller,
  Get,
  Param,
  HttpCode,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam } from '@nestjs/swagger';
import { WalletService } from './wallet.service';

@ApiTags('wallets')
@Controller('wallets')
export class WalletsController {
  private readonly logger = new Logger(WalletsController.name);

  constructor(private readonly walletService: WalletService) {}

  @Get(':userId/balance')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get wallet balance for a user' })
  @ApiParam({ name: 'userId', description: 'User ID' })
  @ApiResponse({
    status: 200,
    description: 'Balance retrieved successfully',
    schema: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        balance: { type: 'number' },
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Wallet not found' })
  async getBalance(@Param('userId') userId: string) {
    this.logger.log(`Getting balance for user: ${userId}`);
    const balance = await this.walletService.getBalance(userId);
    this.logger.log(`Balance for user ${userId}: ${balance}`);
    return {
      userId,
      balance,
    };
  }
}
