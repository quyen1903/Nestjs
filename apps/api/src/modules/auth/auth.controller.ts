import { Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { frontendUrl } from 'src/app.config';
import { setRefreshCookie } from './auth-token.util';
import { AuthService } from './auth.service';
import { AuthenticatedRequest } from './dto/auth-request.dto';
import { GoogleCallbackGuard } from './google-callback.guard';
import { RefreshTokenGuard } from './refresh-token.guard';

// RouterModule already mounts this module under /auth.
@Controller()
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    /** Starts the Google OAuth flow; the guard performs the redirect. */
    @Get('google')
    @UseGuards(AuthGuard('google'))
    googleAuth() {}

    /**
     * Google redirects here after login. The web app then restores the session
     * from the HttpOnly refresh cookie, so no token appears in a URL.
     */
    @Get('google/callback')
    @UseGuards(GoogleCallbackGuard)
    googleAuthCallback(@Req() req: Request, @Res() res: Response) {
        const result = (req as any).user as { refreshToken?: string; error?: string };
        if (!result.refreshToken) {
            return res.redirect(`${frontendUrl()}/login?error=${result.error ?? 'google_failed'}`);
        }

        setRefreshCookie(res, result.refreshToken);
        return res.redirect(`${frontendUrl()}/account`);
    }

    /** Role-independent refresh, used by the web app to restore a session after a reload. */
    @Post('refresh')
    @UseGuards(RefreshTokenGuard)
    async refresh(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
        const result = await this.authService.rotateRefreshToken(req.accountId, req.deviceId, req.refreshToken);
        setRefreshCookie(res, result.refreshToken);
        return result;
    }
}
