import { 
    Injectable,
    UnauthorizedException, 
    BadRequestException, 
    ConflictException,
    BadGatewayException
} from '@nestjs/common';

import { 
    Account,
    AccountType,
    AuthMethod,
    Sex
} from 'prisma/generated/prisma';
import crypto from 'crypto';
import { LoginUserManualDTO } from './dto/login.dto';
import { PrismaService } from 'src/services/prisma/prisma.service';
import { getInfoData } from 'src/shared/utils';
import { IKeyToken } from 'src/shared/interfaces/keyToken.interface';

import { EmailService } from 'src/services/email/email.service';
import { ForgotPasswordDTO } from './dto/forgot-password.dto';
import { randomBytes } from 'node:crypto';
import { ResetPasswordDTO } from './dto/reset-password.dto';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../auth.service';
import { hashToken } from '../auth-token.util';
import { ProducerService } from 'src/services/kafka/services/producer.service';

@Injectable()
export class UserAuthService extends AuthService{

    constructor(
        jwtService: JwtService,
        prismaService: PrismaService,
        private readonly emailService: EmailService,
        producerService: ProducerService,
    ) {
        super(prismaService,jwtService, producerService);
    };

    /**
     * Find user account by email with all related data
     */
    private async findUserAccount(email: string) {
        const normalizedEmail = email.toLowerCase().trim();
        return this.prismaService.account.findFirst({
            where: {
                accountType: AccountType.USER,
                authentication: {
                    email: normalizedEmail
                }
            },
            include: {
                authentication: true,
                profile: true,
                userBehavior: true,
                security: true
            }
        });
    }

    async loginManual(login: LoginUserManualDTO, deviceId: string = crypto.randomUUID()): Promise<{
        user: object;
        accessToken: string;
        refreshToken: string;
    }>{
        const email = login.email.toLowerCase().trim();
        const sessionDeviceId = login.deviceId?.trim() || deviceId;

        const result = await this.prismaService.$transaction(async (tx) => {
            // Find user by email
            const foundUser = await tx.account.findFirst({
                where: {
                    accountType: AccountType.USER,
                    authentication: { email }
                },
                include: {
                    authentication: true,
                    profile: true,
                    userBehavior: true,
                    security: true
                }
            });
            
            if(!foundUser) throw new BadRequestException('User not registered');

            // Verify password
            const passwordHashed = await this.hashPassword(login.password, foundUser.authentication.passwordSalt);
            if (passwordHashed !== foundUser.authentication.passwordHash) {
                throw new UnauthorizedException('Wrong password!!!');
            }

            // Generate tokens
            const { publicKey, privateKey } = await this.generateKeyPair();
            
            // Updated call signature to include deviceId
            const {accessToken, refreshToken} = this.createTokenPair(
                foundUser.id, 
                sessionDeviceId,  // Now includes deviceId
                foundUser.authentication.email, 
                privateKey
            );
            
            if(!accessToken || !refreshToken) throw new BadGatewayException('Create tokens error!!!!!!');

            // Create/update key store within transaction
            await this.upsertKeyStore(foundUser.id, sessionDeviceId, publicKey, refreshToken, tx);

            return {
                user: getInfoData(['id'], foundUser),
                accessToken, 
                refreshToken,
                userId: foundUser.id // Keep for async operations
            };
        });

        // Fire-and-forget metadata update
        setImmediate(async () => {
            try {
                await this.prismaService.accountAuthentication.update({
                    where: { accountId: result.userId },
                    data: {
                        lastLoginAt: BigInt(Date.now()),
                        loginCount: { increment: 1 },
                        updatedAt: BigInt(Date.now())
                    }
                });
            } catch (error) {
                console.error('Failed to update login metadata:', error);
            }
        });

        // Remove userId from response
        const { userId, ...response } = result;
        return response;
    };

    async forgotPassword(forgotPasswordDto: ForgotPasswordDTO): Promise<{ message: string }> {
        const email = forgotPasswordDto.email.toLowerCase().trim();
        
        // Find the user by email
        const user = await this.findUserAccount(email);
        if (!user) {
            // For security reasons, we still return success even if the email doesn't exist
            return { message: 'If your email is registered with us, you will receive a password reset link' };
        }
        
        const resetToken = randomBytes(32).toString('hex');
        
        // Set token expiration (1 hour from now)
        const expiresAt = new Date();
        expiresAt.setHours(expiresAt.getHours() + 1);
        
        await this.prismaService.passwordReset.create({
            data: {
                authId: user.id,
                tokenHash: hashToken(resetToken),
                requestedAt: new Date(),
                expiresAt,
                createdAt: BigInt(Date.now()),
                updatedAt: BigInt(Date.now())
            }
        });

        const emailSent = await this.emailService.sendPasswordResetEmail(email, resetToken);        
        if (!emailSent) throw new BadRequestException('Failed to send reset email');
        
        return { message: 'If your email is registered with us, you will receive a password reset link' };
    }

    async resetPasswordManual(resetPasswordDto: ResetPasswordDTO): Promise<{ message: string }> {
        const { token, password } = resetPasswordDto;
        
        return await this.prismaService.$transaction(async (tx) => {
            const passwordReset = await tx.passwordReset.findFirst({
                where: {
                    tokenHash: hashToken(token),
                    isUsed: false,
                    expiresAt: { gt: new Date() }
                }
            });

            if (!passwordReset) {
                throw new BadRequestException('Invalid or expired token');
            }

            // Consume every outstanding reset token of the account. The count check
            // stops two concurrent requests from both using the same token.
            const now = BigInt(Date.now());
            const consumed = await tx.passwordReset.updateMany({
                where: { id: passwordReset.id, isUsed: false },
                data: { isUsed: true, usedAt: new Date(), attemptCount: { increment: 1 }, updatedAt: now }
            });
            if (consumed.count !== 1) throw new BadRequestException('Invalid or expired token');
            await tx.passwordReset.updateMany({
                where: { authId: passwordReset.authId, isUsed: false },
                data: { isUsed: true, updatedAt: now }
            });

            const salt = randomBytes(32).toString('hex');
            const passwordHashed = await this.hashPassword(password, salt);
            await tx.accountAuthentication.update({
                where: { accountId: passwordReset.authId },
                data: { passwordHash: passwordHashed, passwordSalt: salt, updatedAt: now }
            });

            // Whoever held a session before the reset must log in again.
            await this.logoutAll(passwordReset.authId, tx);

            return { message: 'Password reset successful' };
        });
    }
    
    async validatePasswordResetToken(token: string): Promise<{ valid: boolean }> {
        const passwordReset = await this.prismaService.passwordReset.findFirst({
            where: {
                tokenHash: hashToken(token),
                isUsed: false,
                expiresAt: {
                    gt: new Date()
                }
            }
        });
        
        return { valid: !!passwordReset };
    }

    async findOrCreateGoogleUser(socialData: any, profileData: any) {
        const email = socialData.email.toLowerCase().trim();

        const existingSocial = await this.prismaService.socialAuthentication.findUnique({
            where: { 
                provider_providerId: {
                    provider: 'google',
                    providerId: socialData.providerId
                }
            },
            include: {
                authentication: {
                    include: {
                        account: true
                    }
                }
            }
        });

        let account: Account;

        if (!existingSocial) {
            // Never link automatically: email ownership of password accounts is not
            // verified, so linking could hand the account to whoever registered first.
            const emailOwner = await this.prismaService.accountAuthentication.findUnique({ where: { email } });
            if (emailOwner) {
                throw new ConflictException('Email already registered, please login with your password');
            }

            const currentTime = BigInt(Date.now());
            
            // Create new user and related entities if social record does not exist
            const result = await this.prismaService.$transaction(async (tx) => {
                // 1. Create main account
                const newAccount = await tx.account.create({
                    data: {
                        accountType: AccountType.USER,
                        createdAt: currentTime,
                        updatedAt: currentTime
                    }
                });

                // 2. Create authentication
                const newAuth = await tx.accountAuthentication.create({
                    data: {
                        accountId: newAccount.id,
                        email,
                        authMethod: AuthMethod.OAUTH2_ONLY,
                        isVerified: true, // OAuth accounts are pre-verified
                        createdAt: currentTime,
                        updatedAt: currentTime
                    }
                });

                // 3. Create social authentication
                const newSocial = await tx.socialAuthentication.create({
                    data: {
                        authId: newAccount.id,
                        provider: 'google',
                        providerId: socialData.providerId,
                        providerEmail: email,
                        expiresAt: socialData.expiresAt ? BigInt(socialData.expiresAt) : null,
                        createdAt: currentTime,
                        updatedAt: currentTime
                    }
                });

                // 4. Create profile if data available
                let newProfile = null;
                if (profileData && profileData.name) {
                    newProfile = await tx.accountProfile.create({
                        data: {
                            accountId: newAccount.id,
                            name: profileData.name,
                            avatar: profileData.avatar,
                            language: 'en',
                            createdAt: currentTime,
                            updatedAt: currentTime
                        }
                    });
                }

                // 5. Create user behavior
                await tx.userBehavior.create({
                    data: {
                        accountId: newAccount.id,
                        loyaltyPoints: 0,
                        membershipTier: 'bronze',
                        sex: profileData.sex,
                        dateOfBirth: profileData.dateOfBirth,
                        createdAt: currentTime,
                        updatedAt: currentTime
                    }
                });

                // 6. Create security settings
                await tx.accountSecurity.create({
                    data: {
                        accountId: newAccount.id,
                        roles: ['USER'],
                        permissions: ['user:read', 'user:write'],
                        createdAt: currentTime,
                        updatedAt: currentTime
                    }
                });

                // 7. Create preferences
                await tx.accountPreferences.create({
                    data: {
                        accountId: newAccount.id,
                        createdAt: currentTime,
                        updatedAt: currentTime
                    }
                });

                return { newAccount, newAuth, newSocial, newProfile };
            });

            account = result.newAccount;

            // Create notification thread (outside transaction to avoid complexity)
            await this.prismaService.notificationThread.create({
                data: { 
                    accountId: result.newAccount.id,
                    createdAt: BigInt(Date.now()),
                    updatedAt: BigInt(Date.now())
                }
            });
        } else {
            // Use existing account
            account = existingSocial.authentication.account;
        }

        // Generate Token Pair
        const { publicKey, privateKey } = await this.generateKeyPair();
        const deviceId = crypto.randomUUID();
        
        // Updated call signature to include deviceId
        const { accessToken, refreshToken } = this.createTokenPair(
            account.id, 
            deviceId,  // Now includes deviceId
            email,
            privateKey
        );

        if (!accessToken || !refreshToken) {
            throw new BadGatewayException('Failed to generate tokens');
        }

        // Create key store
        const keyStore = await this.upsertKeyStore(account.id, deviceId, publicKey, refreshToken);
        if (!keyStore) {
            throw new BadGatewayException('Failed to create key store');
        }

        return {
            user: account,
            accessToken,
            refreshToken,
        };
    }
}
