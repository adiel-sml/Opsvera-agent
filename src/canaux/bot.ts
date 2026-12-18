// Le bot Telegram d'Adiel : transmet ses demandes au Directeur et lui présente les actions à valider.
// N'obéit qu'à un seul compte Telegram : celui qui envoie /start en premier (ou celui fixé dans .env).
import type { Approbation, Store } from "../db/store.js";
import { executerApprobation, type Actions } from "../executeur.js";
import type { DemandeCommentaire } from "../scriptsJour.js";
import { TAILLE_MAX_PHOTO, type ApiTelegram, type MiseAJour } from "./telegram.js";

const CLE_PROPRIETAIRE = "telegram_proprietaire";

/** Le menu « / » de Telegram : chaque commande y apparaît avec sa description, prête à toucher. */
export const COMMANDES: { commande: string; description: string }[] = [
  { commande: "tableau", description: "Ouvrir le tableau de bord (équipe, coûts, activité)" },
  { commande: "attente", description: "Ce qui attend ta validation" },
  { commande: "taches", description: "Les tâches en cours" },
  { commande: "scripts", description: "Les scripts facecam Ça Joue, tout de suite" },
  { commande: "commentaire", description: "Répondre à un commentaire (ajoute le texte ou une capture)" },
  { commande: "prospection", description: "Chercher des artisans à contacter pour FlashDevis" },
  { commande: "seo", description: "Contrôler les sites et voir quoi améliorer sur Google" },
  { commande: "idees", description: "Des idées de publications, tout de suite" },
  { commande: "brief", description: "Le brief du matin (argent, abonnements), tout de suite" },
  { commande: "affaires", description: "Le rapport d'affaires : jeux, fonctionnalités, marchés à saisir" },
  { commande: "pub", description: "Quelle vidéo booster, pour qui et avec quel petit budget" },
  { commande: "bilan", description: "Le bilan de la semaine, tout de suite" },
  { commande: "cout", description: "La dépense IA du jour" },
  { commande: "actualiser", description: "Relire le code des applis pour mettre les agents à jour" },
  { commande: "aide", description: "Comment me parler et la liste des commandes" },
];

const AIDE = `Écris-moi simplement ce que tu veux : je transmets au Directeur IA.

Touche le bouton « Menu » (ou tape /) pour retrouver ces raccourcis :
${COMMANDES.map((c) => `/${c.commande} : ${c.description.charAt(0).toLowerCase()}${c.description.slice(1)}`).join("\n")}

Tu peux aussi m'envoyer directement la capture d'écran d'un commentaire.`;

export interface DependancesBot {
  api: ApiTelegram;
  store: Store;
  actions: Actions;
  /** Transmet une demande au Directeur et renvoie sa réponse. */
  gererDemande: (texte: string) => Promise<string>;
  /** Prépare le brief du matin (agent Finance + ce qui attend Adiel). */
  brief?: () => Promise<string>;
  /** Prépare les idées de publications (agent Marketing) : un message par idée. */
  idees?: (maintenant?: Date, encore?: boolean) => Promise<string[]>;
  /** Prépare les scripts facecam du jour : un message par script. */
  scripts?: () => Promise<string[]>;
  /** Lance la prospection FlashDevis : les e-mails arrivent en validations, puis un résumé. */
  prospection?: () => Promise<string>;
  /** Contrôle des sites et actions de référencement (agent SEO) : un message par action. */
  seo?: (maintenant?: Date, force?: boolean) => Promise<string[]>;
  /** Rapport d'affaires de la semaine : un message par affaire. */
  affaires?: () => Promise<string[]>;
  /** Publicités proposées (agent Publicité) : un message par pub. */
  pub?: () => Promise<string[]>;
  /** Propose la réponse à un commentaire (texte ou capture d'écran) : un message par réponse. */
  commentaire?: (d: DemandeCommentaire) => Promise<string[]>;
  /** Prépare le bilan de la semaine (chiffres + priorités du Directeur). */
  bilan?: () => Promise<string>;
  /** Relit le code des applis (veille) et renvoie le compte rendu. */
  actualiser?: () => Promise<string>;
  /** Crée un lien de connexion au tableau de bord. */
  lienTableau?: () => Promise<string>;
  proprietaireFixe?: number;
  budgetJourUsd: number;
}

export function formaterApprobation(a: Approbation): string {
  const c = a.contenu as Record<string, string>;
  const entete = `Validation n°${a.id} · proposée par ${a.agent}\nMotif : ${a.motif || "(non précisé)"}`;
  if (a.type_action === "envoyer_prospection") {
    return `Validation n°${a.id} · prospection FlashDevis\n${c.entreprise} · ${c.metier} · ${c.commune} · créée le ${c.creee_le}\n`
      + `Adresse trouvée sur : ${c.source}\nPourquoi : ${a.motif || "(non précisé)"}\n\nÀ : ${c.destinataire}\nSujet : ${c.sujet}\n\n${c.texte}`;
  }
  if (a.type_action === "envoyer_email") {
    return `${entete}\n\nE-mail à envoyer\nÀ : ${c.destinataire}\nSujet : ${c.sujet}\n\n${c.texte}`;
  }
  return `${entete}\n\nAction : ${a.type_action}\n${JSON.stringify(a.contenu, null, 2)}`;
}

/** Telegram affiche le texte brut : on retire le Markdown que le modèle pourrait quand même écrire. */
export function texteBrut(t: string): string {
  return t
    .replace(/\*\*(.+?)\*\*/gs, "$1")
    .replace(/__(.+?)__/gs, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^(\s*)[*•]\s+/gm, "$1- ")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/gm, "$1$2");
}

export class Bot {
  constructor(private d: DependancesBot) {}

  /** Publie le menu des commandes dans Telegram (bouton « Menu » à côté du champ de saisie). */
  async publierCommandes(): Promise<void> {
    await this.d.api.definirCommandes?.(COMMANDES);
  }

  async proprietaire(): Promise<number | null> {
    return this.d.proprietaireFixe ?? (await this.d.store.getParametre<number>(CLE_PROPRIETAIRE));
  }

  /** Envoie un message à Adiel (si le bot est déjà lié à son compte). */
  async prevenir(texte: string): Promise<void> {
    const proprio = await this.proprietaire();
    if (proprio) await this.d.api.envoyer(proprio, texte);
  }

  /** Envoie plusieurs messages à Adiel, dans l'ordre. */
  async prevenirTous(textes: string[]): Promise<void> {
    for (const t of textes) await this.prevenir(t);
  }

  async notifierApprobation(id: number): Promise<void> {
    const proprio = await this.proprietaire();
    const a = await this.d.store.getApprobation(id);
    if (!proprio || !a) return;
    await this.d.api.envoyer(proprio, formaterApprobation(a), [
      { texte: "✅ Valider", donnee: `v:${a.id}` },
      { texte: "❌ Refuser", donnee: `r:${a.id}` },
    ]);
  }

  async traiter(maj: MiseAJour): Promise<void> {
    if (maj.callback_query) return this.traiterBouton(maj.callback_query);
    const m = maj.message;
    if (!m?.from || m.chat.type !== "private" || (!m.text && !m.photo?.length)) return;

    let proprio = await this.proprietaire();
    const texte = (m.text ?? m.caption ?? "").trim();

    if (texte.startsWith("/start") && proprio === null) {
      await this.d.store.setParametre(CLE_PROPRIETAIRE, m.from.id);
      await this.d.store.journaliser({ agent: "bot", type: "info", contenu: { proprietaire_enregistree: m.from.id } });
      proprio = m.from.id;
      const salut = m.from.first_name ? `Bonjour ${m.from.first_name} !` : "Bonjour !";
      await this.d.api.envoyer(m.chat.id, `${salut} Ce bot est maintenant lié à ton compte : il n'obéira qu'à toi.\n\n${AIDE}`);
      return;
    }

    if (m.from.id !== proprio) {
      // Inconnu : on ne répond rien, on note seulement la tentative.
      await this.d.store.journaliser({ agent: "bot", type: "info", contenu: { refuse: m.from.id } });
      return;
    }

    if (texte.startsWith("/start") || texte.startsWith("/aide") || texte.startsWith("/help")) {
      await this.d.api.envoyer(m.chat.id, AIDE);
      return;
    }
    if (texte.startsWith("/taches")) {
      await this.d.api.envoyer(m.chat.id, await this.resumeTaches());
      return;
    }
    if (texte.startsWith("/attente")) {
      const enAttente = await this.d.store.listerApprobations("en_attente");
      if (enAttente.length === 0) await this.d.api.envoyer(m.chat.id, "Rien n'attend ta validation.");
      for (const a of enAttente) await this.notifierApprobation(a.id);
      return;
    }
    if (texte.startsWith("/brief")) {
      if (!this.d.brief) {
        await this.d.api.envoyer(m.chat.id, "Le brief n'est pas encore en service.");
        return;
      }
      await this.d.api.ecrit(m.chat.id);
      await this.d.api.envoyer(m.chat.id, await this.d.brief());
      return;
    }
    if (texte.startsWith("/prospection")) {
      if (!this.d.prospection) {
        await this.d.api.envoyer(m.chat.id, "La prospection n'est pas encore en service.");
        return;
      }
      await this.d.api.envoyer(m.chat.id, "🔎 Je cherche des artisans à contacter, ça prend quelques minutes…");
      await this.d.api.ecrit(m.chat.id);
      await this.d.api.envoyer(m.chat.id, await this.d.prospection());
      return;
    }
    if (texte.startsWith("/seo")) {
      if (!this.d.seo) {
        await this.d.api.envoyer(m.chat.id, "L'agent SEO n'est pas encore en service.");
        return;
      }
      await this.d.api.envoyer(m.chat.id, "🔍 Je contrôle tes sites et je regarde ce que les gens cherchent, ça prend quelques minutes…");
      await this.d.api.ecrit(m.chat.id);
      const encore = /\b(encore|quand m[eê]me|force)\b/i.test(texte);
      for (const t of await this.d.seo(new Date(), encore)) await this.d.api.envoyer(m.chat.id, t);
      return;
    }
    if (texte.startsWith("/affaires")) {
      if (!this.d.affaires) {
        await this.d.api.envoyer(m.chat.id, "Le rapporteur d'affaires n'est pas encore en service.");
        return;
      }
      await this.d.api.envoyer(m.chat.id, "💼 Je cherche des affaires pour Opsvera, ça prend quelques minutes…");
      await this.d.api.ecrit(m.chat.id);
      for (const t of await this.d.affaires()) await this.d.api.envoyer(m.chat.id, t);
      return;
    }
    if (texte.startsWith("/pub")) {
      if (!this.d.pub) {
        await this.d.api.envoyer(m.chat.id, "L'agent Publicité n'est pas encore en service.");
        return;
      }
      await this.d.api.ecrit(m.chat.id);
      for (const t of await this.d.pub()) await this.d.api.envoyer(m.chat.id, t);
      return;
    }
    if (texte.startsWith("/bilan")) {
      if (!this.d.bilan) {
        await this.d.api.envoyer(m.chat.id, "Le bilan de la semaine n'est pas encore en service.");
        return;
      }
      await this.d.api.ecrit(m.chat.id);
      await this.d.api.envoyer(m.chat.id, await this.d.bilan());
      return;
    }
    if (texte.startsWith("/scripts")) {
      if (!this.d.scripts) {
        await this.d.api.envoyer(m.chat.id, "Les scripts facecam ne sont pas encore en service.");
        return;
      }
      await this.d.api.ecrit(m.chat.id);
      for (const t of await this.d.scripts()) await this.d.api.envoyer(m.chat.id, t);
      return;
    }
    // Une capture d'écran, ou un message qui commence par « /commentaire » ou « commentaire » : réponse à un commentaire.
    const commande = /^\/?(commentaire|reponse|réponse)\b[\s:]*/i.exec(texte);
    if (m.photo?.length || commande) {
      await this.repondreCommentaire(m.chat.id, commande ? texte.slice(commande[0].length) : texte, m.photo);
      return;
    }
    if (texte.startsWith("/idees") || texte.startsWith("/idées")) {
      if (!this.d.idees) {
        await this.d.api.envoyer(m.chat.id, "L'agent Marketing n'est pas encore en service.");
        return;
      }
      await this.d.api.ecrit(m.chat.id);
      const encore = /\b(encore|quand m[eê]me|force)\b/i.test(texte);
      for (const t of await this.d.idees(new Date(), encore)) await this.d.api.envoyer(m.chat.id, t);
      return;
    }
    if (texte.startsWith("/tableau")) {
      if (!this.d.lienTableau) {
        await this.d.api.envoyer(m.chat.id, "Le tableau de bord n'est pas disponible (adresse publique du hub inconnue).");
        return;
      }
      await this.d.api.envoyer(
        m.chat.id,
        `Ton lien vers le tableau de bord (valable 10 minutes, une seule fois) :\n${await this.d.lienTableau()}\n\nNe le transfère à personne.`,
      );
      return;
    }
    if (texte.startsWith("/actualiser")) {
      if (!this.d.actualiser) {
        await this.d.api.envoyer(m.chat.id, "La mise à jour des connaissances n'est pas encore en service.");
        return;
      }
      await this.d.api.envoyer(m.chat.id, "Je relis le code des applis, ça prend une à deux minutes…");
      await this.d.api.ecrit(m.chat.id);
      await this.d.api.envoyer(m.chat.id, await this.d.actualiser());
      return;
    }
    if (texte.startsWith("/cout")) {
      const c = await this.d.store.coutDuJour();
      await this.d.api.envoyer(m.chat.id, `Dépense IA aujourd'hui : ${c.toFixed(3)} $ (plafond : ${this.d.budgetJourUsd} $).`);
      return;
    }

    await this.d.api.ecrit(m.chat.id);
    await this.d.store.ajouterEchange("adiel", texte);
    let reponse: string;
    try {
      reponse = await this.d.gererDemande(texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.d.store.journaliser({ agent: "directeur", type: "erreur", contenu: { erreur: message } });
      reponse = `Le Directeur a rencontré une erreur, la demande est en pause : ${message}`;
    }
    reponse = texteBrut(reponse);
    await this.d.store.ajouterEchange("directeur", reponse);
    await this.d.api.envoyer(m.chat.id, reponse);
  }

  private async repondreCommentaire(chatId: number, texte: string, photo: NonNullable<MiseAJour["message"]>["photo"]) {
    if (!this.d.commentaire) {
      await this.d.api.envoyer(chatId, "Les réponses aux commentaires ne sont pas encore en service.");
      return;
    }
    if (!texte.trim() && !photo?.length) {
      await this.d.api.envoyer(chatId,
        "Envoie le commentaire après /commentaire (par exemple « /commentaire #12 Léa : mon copain gagne toujours »), ou envoie directement une capture d'écran du commentaire.");
      return;
    }
    await this.d.api.ecrit(chatId);
    const images: DemandeCommentaire["images"] = [];
    if (photo?.length) {
      // Telegram propose plusieurs tailles : on prend la plus grande qui reste sous la limite de Claude.
      const choix = [...photo].reverse().find((p) => (p.file_size ?? 0) <= TAILLE_MAX_PHOTO);
      try {
        if (!choix) throw new Error("image trop lourde (5 Mo au plus)");
        images.push({ media_type: "image/jpeg", data: await this.d.api.telechargerPhoto(choix.file_id) });
      } catch (e) {
        await this.d.store.journaliser({ agent: "bot", type: "erreur", contenu: { photo: true, erreur: e instanceof Error ? e.message : String(e) } });
        await this.d.api.envoyer(chatId, "Je n'ai pas pu lire la capture d'écran. Réessaie, ou recopie le commentaire après /commentaire.");
        return;
      }
    }
    for (const t of await this.d.commentaire({ texte, images })) await this.d.api.envoyer(chatId, t);
  }

  private async resumeTaches(): Promise<string> {
    const taches = (await this.d.store.listerTaches({ limite: 50 })).filter(
      (t) => t.statut !== "terminee" && t.statut !== "annulee",
    );
    if (taches.length === 0) return "Aucune tâche en cours.";
    return "Tâches en cours :\n" + taches.map((t) => `#${t.id} [${t.statut}] ${t.titre} (${t.agent})`).join("\n");
  }

  private async traiterBouton(q: NonNullable<MiseAJour["callback_query"]>): Promise<void> {
    const proprio = await this.proprietaire();
    if (q.from.id !== proprio) {
      await this.d.api.repondreBouton(q.id, "Non autorisé");
      return;
    }
    const m = /^([vr]):(\d+)$/.exec(q.data ?? "");
    if (!m) {
      await this.d.api.repondreBouton(q.id);
      return;
    }
    const id = Number(m[2]);
    const decision = m[1] === "v" ? "validee" : "refusee";
    const a = await this.d.store.decider(id, decision);
    await this.d.store.journaliser({ agent: "adiel", type: "approbation", contenu: { id, decision, pris_en_compte: !!a } });
    if (!a) {
      await this.d.api.repondreBouton(q.id, "Déjà traitée");
      return;
    }
    await this.d.api.repondreBouton(q.id, decision === "validee" ? "Validé, j'exécute…" : "Refusé");

    let bilan: string;
    if (decision === "refusee") {
      if (a.tache_id) await this.d.store.majTache(a.tache_id, { statut: "a_faire" });
      bilan = "❌ Refusé : rien n'a été fait.";
    } else {
      const fin = await executerApprobation(this.d.store, this.d.actions, id);
      bilan = fin.statut === "executee"
        ? "✅ Validé et exécuté."
        : `⚠️ Validé, mais l'exécution a échoué : ${(fin.resultat as { erreur?: string } | null)?.erreur ?? "erreur inconnue"}`;
    }
    if (q.message) {
      await this.d.api.modifier(q.message.chat.id, q.message.message_id, `${formaterApprobation(a)}\n\n${bilan}`).catch(() => {});
    }
  }
}

/** Boucle de réception des messages. S'arrête quand `signal` est déclenché. */
export async function ecouter(api: ApiTelegram, bot: Bot, signal: AbortSignal, journal = console): Promise<void> {
  let offset = 0;
  while (!signal.aborted) {
    let majs: MiseAJour[];
    try {
      majs = await api.recevoir(offset, 30, signal);
    } catch (e) {
      if (signal.aborted) break;
      const message = e instanceof Error ? e.message : String(e);
      // Pendant une mise à jour, l'ancienne et la nouvelle version tournent quelques secondes ensemble :
      // Telegram refuse alors l'une des deux (« Conflict »). Ça se règle tout seul.
      if (/Conflict/i.test(message)) journal.log("Une autre version du bot est encore active, nouvel essai dans 5 s.");
      else journal.error("Réception Telegram :", message);
      await new Promise((r) => {
        const t = setTimeout(r, 5000);
        signal.addEventListener("abort", () => { clearTimeout(t); r(undefined); }, { once: true });
      });
      continue;
    }
    for (const maj of majs) {
      offset = maj.update_id + 1;
      try {
        await bot.traiter(maj);
      } catch (e) {
        journal.error("Traitement d'un message :", e instanceof Error ? e.message : e);
      }
    }
  }
}
