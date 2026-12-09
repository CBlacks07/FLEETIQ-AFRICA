import { type ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';

export const ParMinute = (limit: number) => Throttle({ default: { limit, ttl: 60_000 } });

// Freine les robots. Avant la connexion on compte par adresse IP, ensuite par session,
// car beaucoup de téléphones partagent la même adresse chez un opérateur
@Injectable()
export class Limite extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>, ctx?: ExecutionContext): Promise<string> {
    const jeton = req.headers.authorization;
    if (jeton && ctx && !this.reflector.getAllAndOverride('public', [ctx.getHandler(), ctx.getClass()])) {
      return createHash('sha256').update(jeton).digest('hex');
    }
    return super.getTracker(req);
  }

  protected override async throwThrottlingException(): Promise<void> {
    throw new HttpException({ statusCode: 429, message: 'Trop de demandes. Attendez une minute puis réessayez.' }, 429);
  }
}
