import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { config } from './config.js';

// On garde les dates en texte pour éviter les décalages d'heure
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);

export type Requeteur = Pick<pg.ClientBase, 'query'>;

@Injectable()
export class Bd implements OnModuleDestroy {
  readonly pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10, options: '-c timezone=UTC' });

  constructor() {
    this.pool.on('error', (e) => console.error('Connexion Postgres perdue :', e.message));
  }

  async tx<T>(travail: (q: Requeteur) => Promise<T>, debut = 'BEGIN'): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query(debut);
      const resultat = await travail(client);
      await client.query('COMMIT');
      return resultat;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  // Pour lire plusieurs tables sans qu'elles changent entre-temps
  lire<T>(travail: (q: Requeteur) => Promise<T>): Promise<T> {
    return this.tx(travail, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
