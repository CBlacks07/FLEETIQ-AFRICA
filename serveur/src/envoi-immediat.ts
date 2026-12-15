import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { concatMap } from 'rxjs';
import { Taches } from './taches.js';

// Après chaque action, les SMS et notifications push en attente (reçu, pénalité, contrat…) partent avant la réponse.
// En ligne, le serveur s'endort entre deux demandes : sans cela un reçu attendrait le prochain réveil des tâches
@Injectable()
export class EnvoiImmediat implements NestInterceptor {
  constructor(private readonly taches: Taches) {}

  intercept(ctx: ExecutionContext, next: CallHandler) {
    if (ctx.switchToHttp().getRequest<{ method: string }>().method === 'GET') return next.handle();
    return next.handle().pipe(concatMap(async (v: unknown) => {
      await this.taches.envoyerAvis();
      return v;
    }));
  }
}
