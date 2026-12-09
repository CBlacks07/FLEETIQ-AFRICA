import 'reflect-metadata';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import helmet from 'helmet';
import { Auth, AuthController, Garde } from './auth.js';
import { Bd } from './bd.js';
import { CandidatController, CandidaturesController, InscriptionController } from './candidatures.js';
import { FiltreErreurs } from './commun.js';
import { config } from './config.js';
import { GestionController } from './gestion.js';
import { ModeleContratController } from './modele-contrat.js';
import { AppareilsController } from './appareils.js';
import { ProfilController } from './profil.js';
import { Limite } from './limite.js';
import { Paiements, PaiementsController, SimulateurController } from './paiements.js';
import { ReversementsController } from './reversements.js';
import { Sms } from './sms.js';
import { Taches } from './taches.js';
import {
  NotificationsController, VuesConducteurController, VuesEquipeController, VuesGestionnaireController, VuesInvestisseurController,
} from './vues.js';

@Module({
  // Pas de tâches automatiques pendant les tests, on les lance à la main
  imports: [
    ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }]),
    ...(config.NODE_ENV === 'test' ? [] : [ScheduleModule.forRoot()]),
  ],
  controllers: [
    AuthController, InscriptionController, CandidatController, CandidaturesController,
    AppareilsController, GestionController, ModeleContratController, ProfilController, PaiementsController, ReversementsController, VuesGestionnaireController,
    VuesEquipeController, VuesInvestisseurController, VuesConducteurController, NotificationsController,
    ...(config.AGREGATEUR === 'simule' ? [SimulateurController] : []),
  ],
  providers: [
    Bd, Sms, Auth, Paiements, Taches,
    { provide: APP_GUARD, useClass: Limite },
    { provide: APP_GUARD, useClass: Garde },
    { provide: APP_FILTER, useClass: FiltreErreurs },
  ],
})
class AppModule {}

export async function creerApp(options: { silencieux?: boolean } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { rawBody: true, ...(options.silencieux && { logger: ['error'] }) });
  // La vraie adresse du visiteur est transmise par le site, qui tourne sur la même machine
  app.getHttpAdapter().getInstance().set('trust proxy', config.PROXY);
  app.use(helmet());
  if (config.ORIGINE_WEB) app.enableCors({ origin: config.ORIGINE_WEB });
  app.enableShutdownHooks();
  return app;
}
