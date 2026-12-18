// Faux Claude et faux Telegram pour tester sans clé ni réseau.
import type { Bouton, ApiTelegram, MiseAJour } from "../src/canaux/telegram.js";
import type { Ia, Message, RequeteIa } from "../src/ia.js";

let n = 0;

export function reponse(
  contenu: ({ type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown })[],
  stop_reason: Message["stop_reason"] = contenu.some((c) => c.type === "tool_use") ? "tool_use" : "end_turn",
  usage = { input_tokens: 1000, output_tokens: 500 },
): Message {
  return {
    id: `msg_${++n}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason,
    stop_sequence: null,
    content: contenu.map((c) => (c.type === "tool_use" ? { ...c, id: `toolu_${++n}` } : c)),
    usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...usage },
  } as unknown as Message;
}

export const texte = (t: string) => reponse([{ type: "text", text: t }]);
export const appelOutil = (name: string, input: unknown) => reponse([{ type: "tool_use", name, input }]);

/** Rejoue des réponses écrites à l'avance et garde les requêtes reçues. */
export class FauxClaude implements Ia {
  requetes: RequeteIa[] = [];
  constructor(private reponses: Message[]) {}
  async appeler(r: RequeteIa) {
    this.requetes.push(structuredClone(r));
    const suivante = this.reponses.shift();
    if (!suivante) throw new Error("FauxClaude : plus de réponse prévue");
    return suivante;
  }
}

export class FauxTelegram implements ApiTelegram {
  envois: { chatId: number; texte: string; boutons?: Bouton[] }[] = [];
  modifs: { chatId: number; messageId: number; texte: string }[] = [];
  reponsesBoutons: { id: string; texte?: string }[] = [];
  async envoyer(chatId: number, texte: string, boutons?: Bouton[]) {
    this.envois.push({ chatId, texte, boutons });
    return this.envois.length;
  }
  async modifier(chatId: number, messageId: number, texte: string) {
    this.modifs.push({ chatId, messageId, texte });
  }
  async repondreBouton(id: string, texte?: string) {
    this.reponsesBoutons.push({ id, texte });
  }
  async ecrit() {}
  commandes: { commande: string; description: string }[] = [];
  async definirCommandes(c: { commande: string; description: string }[]) {
    this.commandes = c;
  }
  photos: string[] = [];
  async telechargerPhoto(fileId: string) {
    this.photos.push(fileId);
    return Buffer.from(`image ${fileId}`).toString("base64");
  }
  async recevoir(): Promise<MiseAJour[]> {
    return [];
  }
}

let u = 0;
export const msg = (fromId: number, text: string, prenom = "Adiel"): MiseAJour => ({
  update_id: ++u,
  message: { message_id: u, from: { id: fromId, first_name: prenom }, chat: { id: fromId, type: "private" }, text },
});
export const clic = (fromId: number, data: string): MiseAJour => ({
  update_id: ++u,
  callback_query: { id: `cb${u}`, from: { id: fromId }, data, message: { message_id: 99, chat: { id: fromId } } },
});
