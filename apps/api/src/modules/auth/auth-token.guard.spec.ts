import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SuccessInterceptor } from 'src/interceptors/response.interceptor';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync } from 'node:crypto';
import { AccessTokenGuard } from './access-token.guard';
import { readRefreshToken } from './auth-token.util';
import { GoogleCallbackGuard } from './google-callback.guard';
import { RefreshTokenGuard } from './refresh-token.guard';

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});
const jwt = new JwtService({});
const sign = (type?: string) =>
    jwt.sign({ accountId: 'a1', deviceId: 'd1', role: 'USER', ...(type && { type }) }, { privateKey, algorithm: 'RS256', expiresIn: '1h' });
const context = (headers: Record<string, string>) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as any;
const keyTokens = (used: object | null = null) => ({
    findByAccountId: jest.fn().mockResolvedValue({ publicKey }),
    findByUsedRefreshToken: jest.fn().mockResolvedValue(used),
    removeKeyByAccountID: jest.fn(),
});

describe('Google callback', () => {
    it.each([
        [{ error: 'google_email_exists' }, '/login?error=google_email_exists', false],
        [{ refreshToken: 'token' }, '/account', true],
    ])('redirects %j to the web app', async (result, path, setsCookie) => {
        const pass = { canActivate: (ctx: any) => { ctx.switchToHttp().getRequest().user = result; return true; } };
        const module = await Test.createTestingModule({
            controllers: [AuthController],
            providers: [{ provide: AuthService, useValue: {} }],
        })
            .overrideGuard(GoogleCallbackGuard).useValue(pass)
            .overrideGuard(RefreshTokenGuard).useValue(pass)
            .compile();
        const app = module.createNestApplication({ logger: false });
        app.useGlobalInterceptors(new SuccessInterceptor());
        await app.init();
        const res = await request(app.getHttpServer()).get('/google/callback');
        await app.close();

        expect(res.status).toBe(302);
        expect(res.headers.location.endsWith(path)).toBe(true);
        expect(Boolean(res.headers['set-cookie'])).toBe(setsCookie);
    });
});

describe('token guards', () => {
    it.each([['refresh'], [undefined]])('AccessTokenGuard rejects a token of type %s', async (type) => {
        const guard = new AccessTokenGuard(jwt, keyTokens() as any);
        await expect(guard.canActivate(context({ authorization: `Bearer ${sign(type)}` }))).rejects.toThrow(UnauthorizedException);
    });

    it('AccessTokenGuard accepts an access token', async () => {
        const guard = new AccessTokenGuard(jwt, keyTokens() as any);
        await expect(guard.canActivate(context({ authorization: `Bearer ${sign('access')}` }))).resolves.toBe(true);
    });

    it('RefreshTokenGuard accepts only refresh tokens', async () => {
        const guard = new RefreshTokenGuard(jwt, keyTokens() as any);
        await expect(guard.canActivate(context({ 'x-rtoken-id': sign('refresh') }))).resolves.toBe(true);
        await expect(guard.canActivate(context({ cookie: `a=b; refresh_token=${sign('refresh')}` }))).resolves.toBe(true);
        await expect(guard.canActivate(context({ 'x-rtoken-id': sign('access') }))).rejects.toThrow(UnauthorizedException);
    });

    it('RefreshTokenGuard revokes every session when a rotated token is reused', async () => {
        const service = keyTokens({ id: 'used' });
        const guard = new RefreshTokenGuard(jwt, service as any);
        await expect(guard.canActivate(context({ 'x-rtoken-id': sign('refresh') }))).rejects.toThrow(ForbiddenException);
        expect(service.removeKeyByAccountID).toHaveBeenCalledWith('a1');
    });

    it('readRefreshToken ignores cookies with a similar name', () => {
        expect(readRefreshToken({ headers: { cookie: 'xrefresh_token=1; refresh_token_old=2' } } as any)).toBeUndefined();
    });

    it('GoogleCallbackGuard turns failures into redirectable errors', () => {
        const guard = new GoogleCallbackGuard();
        expect(guard.handleRequest(new ConflictException(), null)).toEqual({ error: 'google_email_exists' });
        expect(guard.handleRequest(null, false)).toEqual({ error: 'google_failed' });
        expect(guard.handleRequest(null, { refreshToken: 't' })).toEqual({ refreshToken: 't' });
    });
});
