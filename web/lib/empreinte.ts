// L'empreinte (ou le visage) passe par le téléphone : il signe notre défi, l'empreinte ne quitte jamais l'appareil

const versOctets = (t: string) => {
  const b = t.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b.padEnd(Math.ceil(b.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
};
const versTexte = (o: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function empreintePossible(): Promise<boolean> {
  try {
    return typeof window.PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

// Un message clair quand le téléphone refuse ou que la personne annule
export function erreurEmpreinte(e: unknown): string {
  const nom = e instanceof DOMException ? e.name : '';
  if (nom === 'NotAllowedError' || nom === 'AbortError') return 'Empreinte annulée ou trop lente. Réessayez.';
  if (nom === 'InvalidStateError') return 'Cette empreinte est déjà enregistrée sur cet appareil.';
  if (nom === 'SecurityError') return 'L’empreinte demande une adresse sécurisée (https). Choisissez un code.';
  return 'Votre téléphone n’a pas pu utiliser l’empreinte. Choisissez un code.';
}

export async function creerEmpreinte(o: { defi: string; rpId: string; utilisateur: string; nom: string }) {
  const c = (await navigator.credentials.create({
    publicKey: {
      challenge: versOctets(o.defi),
      rp: { name: 'Fleetiq Africa', id: o.rpId },
      user: { id: versOctets(o.utilisateur), name: o.nom, displayName: o.nom },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none',
      timeout: 60_000,
    },
  })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAttestationResponse;
  const cle = r.getPublicKey?.();
  if (!cle) throw new Error('getPublicKey');
  return { id: c.id, cle: versTexte(cle), alg: r.getPublicKeyAlgorithm(), clientDataJSON: versTexte(r.clientDataJSON) };
}

export async function prouverEmpreinte(o: { defi: string; rpId: string; empreinteId: string }) {
  const c = (await navigator.credentials.get({
    publicKey: {
      challenge: versOctets(o.defi), rpId: o.rpId, userVerification: 'required', timeout: 60_000,
      allowCredentials: [{ type: 'public-key', id: versOctets(o.empreinteId) }],
    },
  })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAssertionResponse;
  return { clientDataJSON: versTexte(r.clientDataJSON), authenticatorData: versTexte(r.authenticatorData), signature: versTexte(r.signature) };
}
