import { Action } from './action';
import { Icone } from './icone';
import { telephone } from '@/lib/format';
import type { Retard } from '@/lib/types';

const aujourdhui = (d: string | null) => d !== null && d.slice(0, 10) === new Date().toISOString().slice(0, 10);

type Pour = Pick<Retard, 'moto' | 'conducteur' | 'dernierSms' | 'messageRelance'>;

// Les montants ne se coupent pas en fin de ligne
const insecable = (t: string) => t.replace(/(\d) (?=\d{3}\b)/g, '$1\u00a0').replace(/ F\b/g, '\u00a0F');

// Le bouton de relance par SMS, avec le message tel que le conducteur le recevra
export function RelanceSms({ r, principal = false }: { r: Pour; principal?: boolean }) {
  if (aujourdhui(r.dernierSms)) return <span className="statut bon petit" title="Un SMS de relance est déjà parti aujourd’hui"><Icone nom="valide" />SMS envoyé</span>;
  return (
    <Action bouton="Envoyer un SMS" icone={principal ? undefined : "message"} titre={`Relancer ${r.conducteur.nom} par SMS`} valider="Envoyer le SMS" fait="SMS de relance envoyé"
      style={principal ? 'principal' : undefined} chemin={`motos/${r.moto}/relance-sms`}
      texte={`Ce message part au ${telephone(r.conducteur.telephone)}. Un seul SMS de relance par jour et par moto.`}
      encart={<p className="apercu-sms">{insecable(r.messageRelance)}</p>} />
  );
}

// « dernier SMS le … », sauf s'il est d'aujourd'hui (le bouton le dit déjà)
export const dernierSms = (r: Pick<Retard, 'dernierSms'>, format: (d: string) => string) =>
  r.dernierSms && !aujourdhui(r.dernierSms) ? `Dernier SMS le ${format(r.dernierSms)}.` : '';
