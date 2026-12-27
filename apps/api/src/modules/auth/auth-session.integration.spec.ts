import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AccountType } from 'prisma/generated/prisma';
import { randomUUID } from 'node:crypto';
import { HttpExceptionFilter } from 'src/exception-filter/http.exception-filter';
import { KeyTokenService } from 'src/modules/keytoken/keytoken.service';
import { EmailService } from 'src/services/email/email.service';
import { ProducerService } from 'src/services/kafka/services/producer.service';
import { PrismaService } from 'src/services/prisma/prisma.service';
import request from 'supertest';
import { ShopController as UserController } from '../user/user.controller';
import { UserService } from '../user/user.service';
import { AccessTokenGuard } from './access-token.guard';
import { AuthController } from './auth.controller';
import { RoleGuard } from './auth-role.guard';
import { AuthService } from './auth.service';
import { Roles } from './roles.decorator';
import { ShopAuthController } from './shop-auth/shop-auth.controller';
import { ShopAuthService } from './shop-auth/shop-auth.service';
import { UserAuthController } from './user-auth/user-auth.controller';
import { UserAuthService } from './user-auth/user-auth.service';

@Controller('probe')
@UseGuards(AccessTokenGuard, RoleGuard)
class ProbeController {
    @Get('user') @Roles(AccountType.USER) user() { return {}; }
    @Get('shop') @Roles(AccountType.SHOP) shop() { return {}; }
}
Controller('shop')(ShopAuthController);

// Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://.../something_test
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)('auth sessions (HTTP + PostgreSQL)', () => {
    const password = 'Passw0rd1';
    let app: INestApplication;
    let prisma: PrismaService;
    let email: { sendPasswordResetEmail: jest.Mock };
    const http = () => request(app.getHttpServer());
    const probe = async (token: string, role = 'user') =>
        (await http().get(`/probe/${role}`).set('Authorization', `Bearer ${token}`)).status;
    const refresh = (token: string) => http().post('/refresh').set('x-rtoken-id', token);
    const post = (path: string, token: string) => http().post(path).set('Authorization', `Bearer ${token}`);
    const newUser = async () => {
        const mail = `${randomUUID()}@example.test`;
        const { body } = await http().post('/user/registerManual').send({ email: mail, password, name: 'Test' }).expect(201);
        const login = async (deviceId: string, pw = password) =>
            http().post('/loginManual').send({ email: mail, password: pw, deviceId });
        return { mail, id: body.user.id as string, login, session: async (d: string) => (await login(d)).body };
    };

    beforeAll(async () => {
        if (!/test/i.test(new URL(url!).pathname)) throw new Error('TEST_DATABASE_URL must name a test database');
        process.env.DATABASE_URL = url;
        jest.spyOn(console, 'log').mockImplementation();
        (BigInt.prototype as any).toJSON = function () { return this.toString(); };
        email = { sendPasswordResetEmail: jest.fn().mockResolvedValue(true) };
        const module = await Test.createTestingModule({
            controllers: [AuthController, UserAuthController, ShopAuthController, UserController, ProbeController],
            providers: [
                PrismaService, KeyTokenService, AuthService, UserAuthService, ShopAuthService, UserService,
                { provide: JwtService, useValue: new JwtService({}) },
                { provide: EmailService, useValue: email },
                { provide: ProducerService, useValue: { produce: jest.fn() } },
            ],
        }).compile();
        app = module.createNestApplication({ logger: false });
        app.useGlobalFilters(new HttpExceptionFilter());
        await app.init();
        prisma = app.get(PrismaService);
    }, 30000);
    afterAll(() => app?.close());

    it('logout revokes the device and the same device can log in again', async () => {
        const user = await newUser();
        const first = await user.session('d1');
        expect(await probe(first.accessToken)).toBe(200);
        await post('/logout', first.accessToken).expect(201);
        expect(await probe(first.accessToken)).toBe(401);
        expect((await refresh(first.refreshToken)).status).toBe(401);
        expect(await probe((await user.session('d1')).accessToken)).toBe(200);
    });

    it('does not accept a refresh token on API routes, nor an access token for refresh', async () => {
        const session = await (await newUser()).session('d1');
        expect(await probe(session.refreshToken)).toBe(401);
        expect((await refresh(session.accessToken)).status).toBe(401);
    });

    it('detects reuse after an attacker refreshed first', async () => {
        const session = await (await newUser()).session('d1');
        const attacker = (await refresh(session.refreshToken)).body;
        expect(await probe(attacker.accessToken)).toBe(200);
        expect((await refresh(session.refreshToken)).status).toBe(403);
        expect(await probe(attacker.accessToken)).toBe(401);
        expect((await refresh(attacker.refreshToken)).status).toBe(401);
    });

    it('lets only one of several concurrent refreshes succeed', async () => {
        const session = await (await newUser()).session('d1');
        const results = await Promise.all([1, 2, 3].map(() => refresh(session.refreshToken)));
        expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    });

    it('logout-all lets a locked-out owner evict an attacker, without touching other accounts', async () => {
        const [user, other] = [await newUser(), await newUser()];
        const stolen = await user.session('d1');
        const attacker = (await refresh(stolen.refreshToken)).body;
        const bystander = await other.session('d1');
        const owner = await user.session('d2');
        await post('/logout-all', owner.accessToken).expect(201);
        expect(await probe(attacker.accessToken)).toBe(401);
        expect((await refresh(attacker.refreshToken)).status).toBe(401);
        expect(await probe(bystander.accessToken)).toBe(200);
    });

    it('password reset works once, revokes sessions and stores no raw token', async () => {
        const user = await newUser();
        const stolen = await user.session('d1');
        await http().post('/forgot-password').send({ email: user.mail }).expect(201);
        const token = email.sendPasswordResetEmail.mock.calls.at(-1)![1];
        const row = await prisma.passwordReset.findFirstOrThrow({ where: { authId: user.id } });
        expect(JSON.stringify(row)).not.toContain(token);

        await http().post('/reset-password').send({ token, password: 'NewPassw0rd1' }).expect(201);
        expect(await probe(stolen.accessToken)).toBe(401);
        expect((await refresh(stolen.refreshToken)).status).toBe(401);
        expect((await user.login('d1')).status).toBe(401);
        expect((await user.login('d1', 'NewPassw0rd1')).status).toBe(201);
        await http().post('/reset-password').send({ token, password }).expect(400);
    });

    it('restores a session from the HttpOnly cookie and clears it on logout', async () => {
        const login = await (await newUser()).login('d1');
        const cookie = login.headers['set-cookie'][0];
        expect(cookie).toMatch(/HttpOnly/);
        expect(cookie).toMatch(/SameSite=Strict/);
        const restored = await http().post('/refresh').set('Cookie', cookie.split(';')[0]).expect(201);
        expect(restored.body).toMatchObject({ role: 'USER', account: { name: 'Test' } });
        const logout = await post('/logout', restored.body.accessToken).expect(201);
        expect(logout.headers['set-cookie'][0]).toMatch(/refresh_token=;/);
    });

    it('stores refresh tokens only as digests', async () => {
        const user = await newUser();
        const first = await user.session('d1');
        const second = (await refresh(first.refreshToken)).body;
        const rows = await prisma.keyToken.findMany({ where: { authId: user.id }, include: { usedTokens: true } });
        const dump = JSON.stringify(rows);
        expect(dump).not.toContain(first.refreshToken);
        expect(dump).not.toContain(second.refreshToken);
    });

    it('keeps shop and user sessions apart', async () => {
        const mail = `${randomUUID()}@example.test`;
        const { body: shop } = await http().post('/shop/register')
            .send({ email: mail, password, name: 'Shop', businessName: 'Shop', businessType: 'Retail' }).expect(201);
        expect(await probe(shop.accessToken, 'shop')).toBe(200);
        expect(await probe(shop.accessToken, 'user')).toBe(403);
        expect((await http().post('/handlerRefreshToken').set('x-rtoken-id', shop.refreshToken)).status).toBe(401);
        const renewed = (await refresh(shop.refreshToken)).body;
        expect(renewed.role).toBe('SHOP');
        expect(await probe(renewed.accessToken, 'shop')).toBe(200);
        await post('/shop/logout-all', renewed.accessToken).expect(201);
        expect(await probe(renewed.accessToken, 'shop')).toBe(401);
    });

    it('refuses Google login for an email that already has an account', async () => {
        const user = await newUser();
        const service = app.get(UserAuthService);
        await expect(service.findOrCreateGoogleUser({ email: user.mail, providerId: randomUUID() }, {})).rejects.toThrow('already registered');
        const profile = { name: 'G', sex: 'FEMALE', dateOfBirth: new Date(0) };
        const social = { email: `${randomUUID()}@example.test`, providerId: randomUUID() };
        const created = await service.findOrCreateGoogleUser(social, profile);
        const again = await service.findOrCreateGoogleUser(social, profile);
        expect(again.user.id).toBe(created.user.id);
        expect(await probe(again.accessToken)).toBe(200);
    });

    it('never returns a stack trace', async () => {
        const res = await http().get('/probe/user').expect(401);
        expect(res.body).not.toHaveProperty('stack');
    });
});
