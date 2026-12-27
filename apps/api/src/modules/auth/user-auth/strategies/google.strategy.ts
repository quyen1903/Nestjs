import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-google-oauth20';
import { ConfigService } from '@nestjs/config';
import { UserAuthService } from '../user-auth.service';
import { AccountProfile, Sex, UserBehavior, UserSocialProvider } from 'prisma/generated/prisma';
@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
    constructor(
        readonly configService: ConfigService,
        private readonly userAuthService: UserAuthService,
    ) {
        super({
            clientID: configService.get<string>('GOOGLE_CLIENT_ID'),
            clientSecret: configService.get<string>('GOOGLE_CLIENT_SECRET'),
            callbackURL: configService.get<string>('GOOGLE_CALLBACK_URL'),
            scope: ['email', 'profile'],
        });
    }

    async validate(_accessToken: string, _refreshToken: string, profile: any) {
    const { id: providerId, name, emails, photos } = profile;

    const social = {
        email: emails[0].value,
        provider: UserSocialProvider.GOOGLE,
        providerId,
        userId: '',
        isActive: true,
        createdAt: BigInt(Date.now()),
        updatedAt: BigInt(Date.now()),
    };

    const userProfile = {
        accountId: '',
        name: name?.givenName + ' ' + name?.familyName,
        phone: '',
        sex: Sex.FEMALE,
        avatar: photos?.[0]?.value ?? '',
        dateOfBirth: new Date(0),
        createdAt: BigInt(Date.now()),
        updatedAt: BigInt(Date.now()),
    };

    const result = await this.userAuthService.findOrCreateGoogleUser(social, userProfile);

    // Nest passes the returned value on as req.user
    return {
        user: result.user,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
    };
    }

}
