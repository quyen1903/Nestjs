import { ShopAuthService } from './shop-auth.service';
import { 
    Body, 
    Controller, 
    Post, 
    UseGuards, 
    Req, 
    Res,
} from "@nestjs/common";
import { LoginManualDTO } from '../dto/loginManual.dto';
import { AccessTokenGuard } from '../access-token.guard';
import { RefreshTokenGuard } from '../refresh-token.guard';
import { RoleGuard } from "../auth-role.guard";
import { Roles } from "../roles.decorator";
import { AccountType } from 'prisma/generated/prisma';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RegisterShopDTO } from './dto/register.dto';
import { AuthenticatedRequest } from '../dto/auth-request.dto';
import { clearRefreshCookie, setRefreshCookie } from '../auth-token.util';
import type { Response } from 'express';

@Controller()
export class ShopAuthController {
    constructor(private readonly shopAuthService: ShopAuthService) {}

    @Post('login')
    async loginShop(@Body() body: LoginManualDTO, @Res({ passthrough: true }) res: Response){
        const result = await this.shopAuthService.login(body);
        setRefreshCookie(res, result.refreshToken);
        return result;
    }

    @Post('logout')
    @UseGuards(AccessTokenGuard, RoleGuard)
    @ApiBearerAuth()
    @Roles(AccountType.SHOP)
    logoutShop(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response){
        clearRefreshCookie(res);
        return this.shopAuthService.logout(req.keyStore)
    }

    @Post('logout-all')
    @UseGuards(AccessTokenGuard, RoleGuard)
    @ApiBearerAuth()
    @Roles(AccountType.SHOP)
    logoutAllShopSessions(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response){
        clearRefreshCookie(res);
        return this.shopAuthService.logoutAll(req.accountId)
    }

    @Post('handlerRefreshToken')
    @UseGuards(RefreshTokenGuard)
    async handleRefreshToken(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response){
        const result = await this.shopAuthService.rotateRefreshToken(
            req.accountId, req.deviceId, req.refreshToken, AccountType.SHOP
        );
        setRefreshCookie(res, result.refreshToken);
        return result;
    }

    @Post('register')
    async registerShop(@Body() body: RegisterShopDTO, @Res({ passthrough: true }) res: Response){
        const result = await this.shopAuthService.register(body);
        setRefreshCookie(res, result.refreshToken);
        return result;
    }
}
