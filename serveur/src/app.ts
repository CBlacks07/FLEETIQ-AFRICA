import 'reflect-metadata';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { waitUntil } from '@vercel/functions';
import helmet from 'helmet';
import { Auth, AuthController, Garde } from './auth.js';
import { Bd } from './bd.js';
import { CandidatController, CandidaturesController, InscriptionController } from './candidatures.js';
import { FiltreErreurs } from './commun.js';
import { config } from './config.js';
import { GestionController } from './gestion.js';
import { HistoriqueMotoController } from './historique-moto.js';
import { EnvoiRelevesController } from './envoi-releves.js';
import { EffacementController, EffacementPersonneController } from './effacement.js';
import { ExportsController } from './exports.js';
import { SignatureController } from './signature.js';
import { ReinvestissementInvestisseurController, ReinvestissementsController } from './reinvestissements.js';
import { MessagesController } from './messages.js';
import { ImportController } from './import-excel.js';
import { ModeleContratController } from './modele-contrat.js';
import { AppareilsController } from './appareils.js';
import { ProfilController } from './profil.js';
import { Limite } from './limite.js';
import { Paiements, PaiementsController, SimulateurController } from './paiements.js';
import { NavigationController } from './navigation.js';
import { RelancesController } from './relances.js';
import { ReversementsController } from './reversements.js';
import { SignalementsController } from './signalements.js';
import { Sms } from './sms.js';
import { Taches, TachesController } from './taches.js';
import { EnvoiImmediat } from './envoi-immediat.js';
import { Push, PushController } from './push.js';
import {
  NotificationsController, VuesConducteurController, VuesEquipeController, VuesGestionnaireController, VuesInvestisseurController,
} from './vues.js';

// Sur Vercel, le serveur ne tourne que quand on l'appelle
const EN_LIGNE = Boolean(process.env.VERCEL);

@Module({
  // Pas de tâches automatiques pendant les tests, on les lance à la main. En ligne, elles sont rattrapées à chaque passage
  imports: [
    ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }]),
    ...(config.NODE_ENV === 'test' || EN_LIGNE ? [] : [ScheduleModule.forRoot()]),
  ],
  controllers: [
    AuthController, InscriptionController, CandidatController, CandidaturesController,
    AppareilsController, TachesController, ImportController, ExportsController, SignatureController, EffacementController, EffacementPersonneController, EnvoiRelevesController, ReinvestissementsController, ReinvestissementInvestisseurController, MessagesController, RelancesController, NavigationController, GestionController, HistoriqueMotoController, SignalementsController, ModeleContratController, ProfilController, PaiementsController, ReversementsController, VuesGestionnaireController,
    VuesEquipeController, VuesInvestisseurController, VuesConducteurController, NotificationsController, PushController,
    ...(config.AGREGATEUR === 'simule' ? [SimulateurController] : []),
  ],
  providers: [
    Bd, Sms, Push, Auth, Paiements, Taches,
    { provide: APP_GUARD, useClass: Limite },
    { provide: APP_GUARD, useClass: Garde },
    { provide: APP_INTERCEPTOR, useClass: EnvoiImmediat },
    { provide: APP_FILTER, useClass: FiltreErreurs },
  ],
})
class AppModule {}

export async function creerApp(options: { silencieux?: boolean } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { rawBody: true, ...(options.silencieux && { logger: ['error'] }) });
  // La vraie adresse du visiteur est transmise par le site, qui tourne sur la même machine
  app.getHttpAdapter().getInstance().set('trust proxy', config.PROXY);
  app.use(helmet());
  // Le site nous transmet l'adresse du visiteur. On ne la croit que s'il donne la clé partagée
  app.use((req: any, _res: unknown, suite: () => void) => {
    const ip = req.headers['x-ip-visiteur'];
    if (config.CLE_SITE && req.headers['x-cle-site'] === config.CLE_SITE && typeof ip === 'string' && ip.length < 100) {
      Object.defineProperty(req, 'ip', { value: ip.split(',')[0]!.trim() });
    }
    suite();
  });
  if (EN_LIGNE) {
    // Au plus une fois par minute, après la réponse, on lance les tâches en retard
    const taches = app.get(Taches);
    let dernier = 0;
    app.use((_req: unknown, _res: unknown, suite: () => void) => {
      if (Date.now() - dernier > 60_000) {
        dernier = Date.now();
        waitUntil(taches.rattraper().catch((e) => console.error('Tâches :', e.message)));
      }
      suite();
    });
  }
  if (config.ORIGINE_WEB) app.enableCors({ origin: config.ORIGINE_WEB });
  app.enableShutdownHooks();
  return app;
}
