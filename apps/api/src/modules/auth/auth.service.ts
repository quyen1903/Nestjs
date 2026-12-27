import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from 'src/services/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'node:crypto';
import { ProducerService } from 'src/services/kafka/services/producer.service';
import { promisify } from 'util';
import { randomBytes } from 'node:crypto';
import { AccountType, KeyToken, Prisma } from 'prisma/generated/prisma';
import { ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL, TokenType, hashToken } from './auth-token.util';

@Injectable()
export class AuthService {
    protected readonly logger = new Logger(this.constructor.name);

    constructor(
        protected readonly prismaService: PrismaService,
        protected readonly jwtService: JwtService,
        protected readonly producerService: ProducerService
    ) {};

    /**
     * 
     * @param password original password
     * @param salt random string
     * @returns hashed password, which had been add salt to hash, almost impossible to brute force
    */
    private readonly hashPasswordAsync = promisify(crypto.argon2);
    protected hashPassword(password:string, salt:string):Promise<string> {
        return this.hashPasswordAsync('argon2id',{
            message:password,
            nonce: salt,
            parallelism: 4,
            tagLength: 64,
            memory: 65536,
            passes: 3,
        }).then(buffer => buffer.toString('hex')); 
    };

    /**
     * 
     * @returns return public key and private key
     * in cryptography
     * public key are use for decrypt and to authorize jwt (this is our use case)
     * private key are use for encrypt and to create jwt (this is our use case)
     * public key are store in database, we drop private key
     * 
     * in both user case, anybody can see public key, it's ok. But dont let any one know your private key
     * create one generateKeyPairAsync function, which return promise, to generate key pair asynchronously, 
     * because crypto.generateKeyPair is callback-based, we need to promisify it to use async/await syntax
     */
    private readonly generateKeyPairAsync = promisify(crypto.generateKeyPair);
    protected generateKeyPair(): Promise<{
        publicKey: string;
        privateKey: string;
    }> {
        return this.generateKeyPairAsync('rsa', {
            modulusLength: 2048,
            publicKeyEncoding: {
                type: 'pkcs1',
                format: 'pem'
            },
            privateKeyEncoding: {
                type: 'pkcs1',
                format: 'pem'
            }
        });
    }

    protected createTokenPair(
        accountId: string,
        deviceId: string,
        email: string,
        privateKey: string,
        role: AccountType = AccountType.USER,
    ) {
        const claims = {
            accountId,
            deviceId,
            email,
            role,
            ...(role === AccountType.SHOP && { permissions: ['order:read', 'order:write'] }),
        };
        const sign = (type: TokenType, expiresIn: typeof ACCESS_TOKEN_TTL | typeof REFRESH_TOKEN_TTL) =>
            this.jwtService.sign({ ...claims, type }, { privateKey, algorithm: 'RS256', expiresIn });

        return {
            accessToken: sign('access', ACCESS_TOKEN_TTL),
            refreshToken: sign('refresh', REFRESH_TOKEN_TTL),
        };
    }

    /** Stores the session for one device and re-activates it if it was logged out before. */
    protected async upsertKeyStore(
        accountId: string,
        deviceId: string,
        publicKey: string,
        refreshToken: string,
        client: Prisma.TransactionClient = this.prismaService,
    ) {
        const now = BigInt(Date.now());
        const session = { publicKey, refreshToken: hashToken(refreshToken), isActive: true, updatedAt: now };

        return client.keyToken.upsert({
            where: { authId_deviceId: { authId: accountId, deviceId } },
            update: session,
            create: { ...session, authId: accountId, deviceId, createdAt: now },
        });
    }

    /**
     * Exchanges a refresh token for a new pair. Reuse of an already rotated token
     * is detected in RefreshTokenGuard, which revokes every session of the account.
     */
    async rotateRefreshToken(
        accountId: string,
        deviceId: string,
        currentRefreshToken: string,
        accountType?: AccountType,
    ) {
        const account = await this.prismaService.account.findFirst({
            where: { id: accountId, ...(accountType && { accountType }) },
            include: { authentication: true, profile: true },
        });
        if (!account?.authentication) throw new UnauthorizedException('Invalid refresh token');

        const { email } = account.authentication;
        const { publicKey, privateKey } = await this.generateKeyPair();
        const tokens = this.createTokenPair(accountId, deviceId, email, privateKey, account.accountType);
        const currentHash = hashToken(currentRefreshToken);

        await this.prismaService.$transaction(async (tx) => {
            const where = { authId: accountId, deviceId, refreshToken: currentHash, isActive: true };
            const keyStore = await tx.keyToken.findFirst({ where });
            // The conditional update lets only one of several concurrent refreshes win.
            const rotated = await tx.keyToken.updateMany({
                where,
                data: { publicKey, refreshToken: hashToken(tokens.refreshToken), updatedAt: BigInt(Date.now()) },
            });
            if (!keyStore || rotated.count !== 1) throw new UnauthorizedException('Invalid refresh token');

            await tx.refreshTokenUsed.create({
                data: {
                    keyTokenId: keyStore.id,
                    token: currentHash,
                    reason: 'refresh',
                    createdAt: BigInt(Date.now()),
                },
            });
        });

        return {
            ...tokens,
            role: account.accountType,
            account: { id: account.id, email, name: account.profile?.name },
        };
    }

    async logout(keyStore: KeyToken) {
        return this.prismaService.keyToken.updateMany({
            where: { authId: keyStore.authId, deviceId: keyStore.deviceId },
            data: { isActive: false, updatedAt: BigInt(Date.now()) },
        });
    }

    /** Revokes every session of the account, on all devices. */
    async logoutAll(accountId: string, client: Prisma.TransactionClient = this.prismaService) {
        return client.keyToken.updateMany({
            where: { authId: accountId, isActive: true },
            data: { isActive: false, updatedAt: BigInt(Date.now()) },
        });
    }
}
