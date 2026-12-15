// Le téléphone reste reconnu, sauf si on demande à l'oublier
export async function quitter(oublier = false) {
  // Cet appareil cesse de recevoir les notifications de ce compte
  try {
    const r = await navigator.serviceWorker?.getRegistration();
    await (await r?.pushManager.getSubscription())?.unsubscribe();
  } catch { /* pas de notifications sur cet appareil */ }
  await fetch(`/api/connexion${oublier ? '?oublier=1' : ''}`, { method: 'DELETE' });
  window.location.assign('/connexion');
}

// Envoie une action au serveur et renvoie un message clair en cas de problème
export async function envoyer(chemin: string, methode: string, corps: Record<string, unknown>): Promise<{ erreur?: string; donnees?: any }> {
  let body: BodyInit;
  const headers: Record<string, string> = {};
  if (Object.values(corps).some((v) => v instanceof File || (Array.isArray(v) && v[0] instanceof File))) {
    const f = new FormData();
    // Plusieurs photos partent sous le même nom
    for (const [cle, v] of Object.entries(corps)) for (const x of Array.isArray(v) ? v : [v]) f.append(cle, x instanceof File ? x : String(x));
    body = f;
  } else {
    body = JSON.stringify(corps);
    headers['content-type'] = 'application/json';
  }
  try {
    const r = await fetch(`/api/${chemin}`, { method: methode, headers, body });
    if (r.ok) return { donnees: await r.json().catch(() => null) };
    if (r.status === 401 && !['connexion', 'inscription', 'deverrouiller'].includes(chemin)) return { erreur: 'Votre session est terminée. Rechargez la page pour vous reconnecter.' };
    if (r.status === 413) return { erreur: 'Le fichier est trop lourd (5 Mo maximum).' };
    const e = await r.json().catch(() => null);
    const details = e?.erreurs?.map((x: { message: string }) => x.message).join('. ');
    return { erreur: details || e?.message || 'Le serveur n’a pas pu enregistrer. Réessayez.' };
  } catch {
    return { erreur: 'Pas de connexion. Vérifiez le réseau puis réessayez.' };
  }
}
