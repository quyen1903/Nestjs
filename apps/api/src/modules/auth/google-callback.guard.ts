import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** Keeps failures as data so the callback can redirect the browser instead of showing JSON. */
@Injectable()
export class GoogleCallbackGuard extends AuthGuard('google') {
    private readonly logger = new Logger(GoogleCallbackGuard.name);

    handleRequest(err: any, user: any): any {
        if (err instanceof ConflictException) return { error: 'google_email_exists' };
        if (err) this.logger.error('Google login failed', err.stack);
        return err || !user ? { error: 'google_failed' } : user;
    }
}
