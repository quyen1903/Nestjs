import { Injectable, NotFoundException } from "@nestjs/common";
import { hashToken } from "src/modules/auth/auth-token.util";
import { PrismaService } from "src/services/prisma/prisma.service";
//import { KeyToken, RefreshTokenUsed } from "@prisma/client";
// import { KeyToken, RefreshTokenUsed } from "@prisma/client";
import { 
    KeyToken, 
    RefreshTokenUsed 
} from "prisma/generated/prisma";

@Injectable()
export class KeyTokenService {
    constructor(private readonly prismaService: PrismaService){}
        
    /**
     * Upsert key token for shop account with device support
     */
    async upsertShopKeyToken({ 
        accountId, 
        deviceId, 
        publicKey, 
        refreshToken 
    }: {
        accountId: string,
        deviceId: string,
        publicKey: string,
        refreshToken: string
    }): Promise<KeyToken> {
        const currentTime = BigInt(Date.now());
        
        return this.prismaService.keyToken.upsert({
            where: { 
                authId_deviceId: {
                    authId: accountId,
                    deviceId: deviceId
                }
            },
            update: { 
                publicKey, 
                refreshToken: hashToken(refreshToken),
                isActive: true,
                updatedAt: currentTime
            },
            create: { 
                authId: accountId,
                deviceId,
                publicKey, 
                refreshToken: hashToken(refreshToken),
                isActive: true,
                createdAt: currentTime,
                updatedAt: currentTime
            },
        });
    }

    /**
     * Find key token by account ID (returns all active tokens for the account)
     */
    async findByAccountId(accountId: string, deviceId: string): Promise<KeyToken> {
        return this.prismaService.keyToken.findFirst({
            where: {
                authId: accountId,
                deviceId,
                isActive: true
            }
        });
    }

    /**
     * Find specific key token by account ID and device ID
     */
    async findByAccountIdAndDeviceId(accountId: string, deviceId: string): Promise<KeyToken | null> {
        return this.prismaService.keyToken.findFirst({
            where: {
                authId: accountId,
                deviceId: deviceId,
                isActive: true
            },
        });
    }

    /**
     * Remove all key tokens for an account (logout from all devices)
     */
    async removeKeyByAccountID(accountId: string): Promise<{ count: number }> {
        const currentTime = BigInt(Date.now());
        
        return this.prismaService.keyToken.updateMany({
            where: { 
                authId: accountId,
                isActive: true
            },
            data: {
                isActive: false,
                updatedAt: currentTime
            }
        });
    }

    /**
     * Remove specific key token by device (logout from specific device)
     */
    async removeKeyByAccountIdAndDeviceId(accountId: string, deviceId: string): Promise<KeyToken | null> {
        const keyToken = await this.findByAccountIdAndDeviceId(accountId, deviceId);
        if (!keyToken) throw new NotFoundException("KeyToken not found");

        const currentTime = BigInt(Date.now());

        return this.prismaService.keyToken.update({
            where: { id: keyToken.id },
            data: {
                isActive: false,
                updatedAt: currentTime
            }
        });
    }

    /**
     * Find key token by refresh token
     */
    async findByRefreshToken(refreshToken: string): Promise<KeyToken | null> {
        return this.prismaService.keyToken.findFirst({
            where: { 
                refreshToken: hashToken(refreshToken),
                isActive: true
            },
        });
    }

    /**
     * Find used refresh token record
     */
    async findByUsedRefreshToken(token: string): Promise<RefreshTokenUsed | null> {
        return this.prismaService.refreshTokenUsed.findFirst({
            where: { token: hashToken(token) },
        });
    }

    /**
     * Create used token record
     */
    async createUsedTokenRecord(
        keyTokenId: string, 
        token: string, 
        reason?: string,
        userAgent?: string,
        ipAddress?: string,
        deviceInfo?: string
    ): Promise<RefreshTokenUsed> {
        const currentTime = BigInt(Date.now());

        return this.prismaService.refreshTokenUsed.create({
            data: {
                keyTokenId,
                token: hashToken(token),
                reason,
                userAgent,
                ipAddress,
                deviceInfo,
                createdAt: currentTime,
                updatedAt: currentTime
            }
        });
    }

    /**
     * Clean up expired tokens
     */
    async cleanupExpiredTokens(): Promise<{ count: number }> {
        const currentTime = BigInt(Date.now());

        return this.prismaService.keyToken.updateMany({
            where: {
                expiresAt: {
                    lt: currentTime
                },
                isActive: true
            },
            data: {
                isActive: false,
                updatedAt: currentTime
            }
        });
    }

    /**
     * Get active session count for an account
     */
    async getActiveSessionCount(accountId: string): Promise<number> {
        return this.prismaService.keyToken.count({
            where: {
                authId: accountId,
                isActive: true
            }
        });
    }

    /**
     * Get all active sessions for an account with details
     */
    async getActiveSessionsWithDetails(accountId: string): Promise<KeyToken[]> {
        return this.prismaService.keyToken.findMany({
            where: {
                authId: accountId,
                isActive: true
            },
            orderBy: {
                updatedAt: 'desc'
            }
        });
    }

    /**
     * Revoke all sessions except current one
     */
    async revokeOtherSessions(accountId: string, currentDeviceId: string): Promise<{ count: number }> {
        const currentTime = BigInt(Date.now());

        return this.prismaService.keyToken.updateMany({
            where: {
                authId: accountId,
                deviceId: {
                    not: currentDeviceId
                },
                isActive: true
            },
            data: {
                isActive: false,
                updatedAt: currentTime
            }
        });
    }
}
