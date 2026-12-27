import { createHash } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';

export type TokenType = 'access' | 'refresh';

export const ACCESS_TOKEN_TTL = '1h';
export const REFRESH_TOKEN_TTL = '6h';
const REFRESH_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

const REFRESH_COOKIE = 'refresh_token';

/**
 * Refresh and reset tokens are high-entropy, so a plain SHA-256 digest is enough
 * to keep a leaked database from exposing usable tokens.
 */
export const hashToken = (token: string): string =>
    createHash('sha256').update(token).digest('hex');

const refreshCookieOptions = (): CookieOptions => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/v1/api/auth',
});

export const setRefreshCookie = (res: Response, refreshToken: string): void => {
    res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshCookieOptions(), maxAge: REFRESH_TOKEN_TTL_MS });
};

export const clearRefreshCookie = (res: Response): void => {
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
};

/** API clients send the header; browsers send the HttpOnly cookie. */
export const readRefreshToken = (req: Pick<Request, 'headers'>): string | undefined => {
    const header = req.headers['x-rtoken-id'];
    if (typeof header === 'string' && header) return header;

    const prefix = `${REFRESH_COOKIE}=`;
    return req.headers.cookie
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(prefix))
        ?.slice(prefix.length) || undefined;
};
