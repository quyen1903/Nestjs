import { UserAuthService } from './user-auth.service';
import { Body, Controller, Post, Get, Query, UseGuards, Req, Res } from "@nestjs/common";
import { LoginUserManualDTO } from "./dto/login.dto";
import { IKeyToken } from "src/shared/interfaces/keyToken.interface";
import { ForgotPasswordDTO } from "./dto/forgot-password.dto";
import { ResetPasswordDTO } from "./dto/reset-password.dto";
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard } from '../access-token.guard';
import { RefreshTokenGuard } from '../refresh-token.guard';
import { AuthenticatedRequest } from '../dto/auth-request.dto';
import { RoleGuard } from '../auth-role.guard';
import { Roles } from '../roles.decorator';
import { clearRefreshCookie, setRefreshCookie } from '../auth-token.util';
import { AccountType } from 'prisma/generated/prisma';
import type { Response } from 'express';
@Controller()
export class UserAuthController {
  constructor(private readonly userAuthService: UserAuthService) {}

    @Post('loginManual')
    async loginUser(@Body() body: LoginUserManualDTO, @Res({ passthrough: true }) res: Response){
        const result = await this.userAuthService.loginManual(body);
        setRefreshCookie(res, result.refreshToken);
        return result;
    }
    
    @ApiBearerAuth()
    @Post('logout')
    @UseGuards(AccessTokenGuard)
    logoutUser(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response){
        clearRefreshCookie(res);
        return this.userAuthService.logout(req.keyStore)
    }

    @ApiBearerAuth()
    @Post('logout-all')
    @UseGuards(AccessTokenGuard, RoleGuard)
    @Roles(AccountType.USER)
    logoutAllUserSessions(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response){
        clearRefreshCookie(res);
        return this.userAuthService.logoutAll(req.accountId)
    }

    @Post('handlerRefreshToken')
    @UseGuards(RefreshTokenGuard)
    async handleRefreshToken(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response){
        const result = await this.userAuthService.rotateRefreshToken(
            req.accountId, req.deviceId, req.refreshToken, AccountType.USER
        );
        setRefreshCookie(res, result.refreshToken);
        return result;
    }

    @Post('forgot-password')
    async forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDTO) {
        return this.userAuthService.forgotPassword(forgotPasswordDto);
    }
    
    @Post('reset-password')
    async resetPassword(@Body() resetPasswordDto: ResetPasswordDTO) {
        return this.userAuthService.resetPasswordManual(resetPasswordDto);
    }
    
    @Get('validate-reset-token')
    async validateResetToken(@Query('token') token: string) {
        return this.userAuthService.validatePasswordResetToken(token);
    }
}
