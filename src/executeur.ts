// L'exécuteur réalise les actions validées par Adiel. C'est du code ordinaire : l'IA n'y a pas accès.
import type { Approbation, Store } from "./db/store.js";

export type Action = (contenu: Record<string, unknown>) => Promise<unknown>;
export type Actions = Record<string, Action>;

export interface ConfigEmail {
  brevoApiKey?: string;
  expediteur: string;
  expediteurNom: string;
  fetch?: typeof fetch;
}

/** Envoi d'un e-mail par l'API Brevo (même compte que le site opsvera.fr). */
async function envoyerBrevo(cfg: ConfigEmail, c: Record<string, unknown>, entetes?: (destinataire: string) => Record<string, string>) {
  if (!cfg.brevoApiKey) throw new Error("Envoi d'e-mails non configuré : ajoute BREVO_API_KEY dans .env");
  const destinataire = String(c.destinataire ?? "");
  const sujet = String(c.sujet ?? "");
  const texte = String(c.texte ?? "");
  if (!destinataire || !sujet || !texte) throw new Error("E-mail incomplet (destinataire, sujet ou texte manquant)");
  const r = await (cfg.fetch ?? fetch)("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": cfg.brevoApiKey, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: cfg.expediteurNom, email: cfg.expediteur },
      to: [{ email: destinataire }],
      subject: sujet,
      textContent: texte,
      ...(entetes ? { headers: entetes(destinataire) } : {}),
    }),
  });
  if (!r.ok) throw new Error(`Brevo a refusé l'envoi (HTTP ${r.status}) : ${(await r.text().catch(() => "")).slice(0, 300)}`);
  return { envoye: true, destinataire, reponse: await r.json().catch(() => null) };
}

export function actionEnvoyerEmail(cfg: ConfigEmail): Action {
  return (c) => envoyerBrevo(cfg, c);
}

/**
 * Envoi d'un e-mail de prospection : refusé si l'adresse s'est désinscrite entre-temps ; ajoute l'en-tête
 * de désabonnement en un clic (les messageries affichent alors « Se désabonner »). Le prospect passe à « envoyé ».
 */
export function actionEnvoyerProspection(cfg: ConfigEmail & { store: Store; lienDesinscription?: (email: string) => string }): Action {
  return async (c) => {
    const lien = cfg.lienDesinscription;
    if (!lien) throw new Error("Désinscription non configurée (HUB_SECRET et adresse publique du hub) : e-mail non envoyé");
    const destinataire = String(c.destinataire ?? "");
    if (await cfg.store.estOppose(destinataire)) throw new Error("Cette adresse s'est désinscrite : e-mail non envoyé");
    const r = await envoyerBrevo(cfg, c, (d) => ({
      "List-Unsubscribe": `<${lien(d)}>, <mailto:${cfg.expediteur}?subject=STOP>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }));
    if (c.siren) {
      await cfg.store.enregistrerProspect({ siren: String(c.siren), nom: String(c.entreprise ?? c.siren), statut: "envoye" });
    }
    return r;
  };
}

/**
 * Exécute une approbation déjà validée. Ne fait rien si elle n'est pas au statut « validee »,
 * ce qui empêche toute double exécution.
 */
export async function executerApprobation(store: Store, actions: Actions, id: number): Promise<Approbation> {
  const a = await store.getApprobation(id);
  if (!a) throw new Error(`Approbation ${id} introuvable`);
  if (a.statut !== "validee") throw new Error(`Approbation ${id} non validée (statut : ${a.statut})`);

  const action = actions[a.type_action];
  let fin: Approbation | null;
  try {
    if (!action) throw new Error(`Aucune action « ${a.type_action} » n'est disponible`);
    const resultat = await action(a.contenu);
    fin = await store.terminerExecution(id, "executee", resultat);
    if (a.tache_id) await store.majTache(a.tache_id, { statut: "terminee" });
    await store.journaliser({ tache_id: a.tache_id, agent: "executeur", type: "execution", contenu: { approbation: id, ok: true, resultat } });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    fin = await store.terminerExecution(id, "echec", { erreur: message });
    if (a.tache_id) await store.majTache(a.tache_id, { statut: "en_echec" });
    await store.journaliser({ tache_id: a.tache_id, agent: "executeur", type: "erreur", contenu: { approbation: id, erreur: message } });
  }
  return fin ?? (await store.getApprobation(id))!;
}
