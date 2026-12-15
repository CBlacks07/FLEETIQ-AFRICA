'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { envoyer } from '@/lib/envoyer';
import { Icone } from './icone';

// L'invitation à installer, que Chrome donne une seule fois, parfois avant l'ouverture des Paramètres
interface Invitation extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
declare global { interface Window { invitationInstaller?: Invitation | null } }

const PAGES_PUBLIQUES = ['/connexion', '/inscription', '/mot-de-passe'];

async function abonnementActuel() {
  const r = await navigator.serviceWorker.getRegistration();
  return (await r?.pushManager.getSubscription()) ?? null;
}

// La clé publique du serveur, ou null si le site n'a pas de notifications
async function clePublique(): Promise<string | null> {
  const r = await fetch('/api/push/cle', { cache: 'no-store' }).catch(() => null);
  return r?.ok ? (await r.json()).cle : null;
}

// La clé publique arrive en base64url ; le navigateur la veut en octets
function octets(cle: string) {
  const b = atob(cle.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(cle.length / 4) * 4, '='));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

// Dans la page racine : prépare l'application et garde l'abonnement à jour après une reconnexion
export function PreparerApplication() {
  const chemin = usePathname();
  useEffect(() => {
    const garder = (e: Event) => { e.preventDefault(); window.invitationInstaller = e as Invitation; };
    window.addEventListener('beforeinstallprompt', garder);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => window.removeEventListener('beforeinstallprompt', garder);
  }, []);
  useEffect(() => {
    if (PAGES_PUBLIQUES.some((p) => chemin.startsWith(p)) || !('serviceWorker' in navigator) || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    abonnementActuel().then((a) => a && envoyer('push/abonnement', 'POST', a.toJSON() as Record<string, unknown>)).catch(() => {});
  }, [chemin]);
  return null;
}

type EtatNotif = 'chargement' | 'impossible' | 'iphone' | 'indisponible' | 'bloquees' | 'actives' | 'inactives';

function Installer() {
  const [etat, setEtat] = useState<'installee' | 'bouton' | 'iphone' | 'menu' | null>(null);
  useEffect(() => {
    const installee = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const choisir = () => setEtat(installee ? 'installee' : window.invitationInstaller ? 'bouton' : iphone ? 'iphone' : 'menu');
    choisir();
    window.addEventListener('beforeinstallprompt', choisir);
    window.addEventListener('appinstalled', () => setEtat('installee'));
    return () => window.removeEventListener('beforeinstallprompt', choisir);
  }, []);

  async function installer() {
    const invitation = window.invitationInstaller;
    if (!invitation) return;
    await invitation.prompt();
    const { outcome } = await invitation.userChoice;
    window.invitationInstaller = null;
    setEtat(outcome === 'accepted' ? 'installee' : 'menu');
  }

  if (!etat) return null;
  return (
    <div className="ligne-reglage">
      <span className="pastille"><Icone nom="accueil" /></span>
      <div>
        <strong>Application sur l’écran d’accueil</strong>
        {etat === 'installee' && <span className="doux petit">Installée sur cet appareil.</span>}
        {etat === 'bouton' && <span className="doux petit">Une icône Fleetiq Africa, qui s’ouvre en plein écran comme une application.</span>}
        {etat === 'iphone' && <span className="doux petit">Dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».</span>}
        {etat === 'menu' && <span className="doux petit">Ouvrez le menu du navigateur, puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</span>}
      </div>
      {etat === 'bouton' && <button type="button" className="bouton principal" onClick={installer}>Installer</button>}
    </div>
  );
}

function Notifications() {
  const [etat, setEtat] = useState<EtatNotif>('chargement');
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState('');

  async function lire() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
      return setEtat(iphone ? 'iphone' : 'impossible');
    }
    if (!(await clePublique())) return setEtat('indisponible');
    if (Notification.permission === 'denied') return setEtat('bloquees');
    setEtat((await abonnementActuel()) && Notification.permission === 'granted' ? 'actives' : 'inactives');
  }

  useEffect(() => {
    lire();
  }, []);

  async function activer() {
    setEnvoi(true);
    setMessage('');
    try {
      if ((await Notification.requestPermission()) !== 'granted') return setEtat('bloquees');
      const cle = await clePublique();
      if (!cle) return setEtat('indisponible');
      const enregistrement = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const a = (await enregistrement.pushManager.getSubscription())
        ?? await enregistrement.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cle) });
      const r = await envoyer('push/abonnement', 'POST', a.toJSON() as Record<string, unknown>);
      if (r.erreur) return setMessage(r.erreur);
      setEtat('actives');
      await envoyer('push/essai', 'POST', { endpoint: a.endpoint });
      setMessage('Un avis d’essai vient de partir vers cet appareil.');
    } catch {
      setMessage('Les notifications n’ont pas pu être activées. Réessayez dans un instant.');
    } finally {
      setEnvoi(false);
    }
  }

  async function desactiver() {
    setEnvoi(true);
    const a = await abonnementActuel();
    if (a) {
      await envoyer('push/abonnement', 'DELETE', { endpoint: a.endpoint });
      await a.unsubscribe().catch(() => {});
    }
    setEnvoi(false);
    setMessage('');
    setEtat('inactives');
  }

  async function essai() {
    const a = await abonnementActuel();
    if (!a) return setEtat('inactives');
    const r = await envoyer('push/essai', 'POST', { endpoint: a.endpoint });
    setMessage(r.erreur ?? 'Un avis d’essai vient de partir vers cet appareil.');
  }

  if (etat === 'chargement' || etat === 'indisponible') return null;
  return (
    <div className="ligne-reglage">
      <span className={`pastille ${etat === 'actives' ? 'bon' : ''}`}><Icone nom="message" /></span>
      <div>
        <strong>Notifications sur cet appareil</strong>
        {etat === 'actives' && <span className="doux petit">Activées. Vos avis s’affichent ici, même application fermée. Les SMS continuent.</span>}
        {etat === 'inactives' && <span className="doux petit">Recevez vos avis tout de suite, même application fermée. Les SMS continuent.</span>}
        {etat === 'bloquees' && <span className="doux petit">Bloquées par le navigateur. Autorisez les notifications pour ce site dans les réglages du navigateur, puis revenez ici.</span>}
        {etat === 'iphone' && <span className="doux petit">Sur iPhone, installez d’abord l’application sur l’écran d’accueil, puis ouvrez-la pour activer les notifications.</span>}
        {etat === 'impossible' && <span className="doux petit">Ce navigateur ne permet pas les notifications. Essayez avec Chrome.</span>}
        {message && <span className="petit" role="status">{message}</span>}
      </div>
      {etat === 'inactives' && <button type="button" className="bouton principal" disabled={envoi} onClick={activer}>{envoi ? 'Un instant…' : 'Activer'}</button>}
      {etat === 'actives' && (
        <span className="en-ligne">
          <button type="button" className="bouton leger" onClick={essai}>Essai</button>
          <button type="button" className="bouton leger" disabled={envoi} onClick={desactiver}>Désactiver</button>
        </span>
      )}
    </div>
  );
}

// Le bloc des Paramètres de chaque espace
export function CetAppareil() {
  return (
    <section className="bloc">
      <h2>Application et notifications</h2>
      <Installer />
      <Notifications />
    </section>
  );
}
