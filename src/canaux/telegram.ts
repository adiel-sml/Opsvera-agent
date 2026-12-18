// Accès minimal à l'API Bot de Telegram (sans dépendance), en « long polling » : aucun port à ouvrir sur le serveur.

export interface Bouton {
  texte: string;
  donnee: string;
}

export interface MiseAJour {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string };
    chat: { id: number; type: string };
    text?: string;
    caption?: string;
    photo?: { file_id: string; file_size?: number; width: number; height: number }[];
  };
  callback_query?: {
    id: string;
    from: { id: number };
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
}

export interface ApiTelegram {
  envoyer(chatId: number, texte: string, boutons?: Bouton[]): Promise<number>;
  modifier(chatId: number, messageId: number, texte: string): Promise<void>;
  repondreBouton(callbackId: string, texte?: string): Promise<void>;
  ecrit(chatId: number): Promise<void>;
  recevoir(offset: number, attenteSecondes: number, signal?: AbortSignal): Promise<MiseAJour[]>;
  /** Télécharge une photo envoyée au bot et la renvoie en base64 (JPEG). */
  telechargerPhoto(fileId: string): Promise<string>;
  /** Remplit le menu « / » du bot : commandes et descriptions. */
  definirCommandes?(commandes: { commande: string; description: string }[]): Promise<void>;
}

/** Claude accepte des images jusqu'à 5 Mo. */
export const TAILLE_MAX_PHOTO = 5 * 1024 * 1024;

const LIMITE = 4000; // Telegram refuse les messages de plus de 4096 caractères.

export function decouper(texte: string, limite = LIMITE): string[] {
  if (texte.length <= limite) return [texte];
  const morceaux: string[] = [];
  let reste = texte;
  while (reste.length > limite) {
    let coupe = reste.lastIndexOf("\n", limite);
    if (coupe < limite / 2) coupe = limite;
    morceaux.push(reste.slice(0, coupe));
    reste = reste.slice(coupe).replace(/^\n/, "");
  }
  if (reste) morceaux.push(reste);
  return morceaux;
}

export class TelegramHttp implements ApiTelegram {
  constructor(private token: string, private f: typeof fetch = fetch) {}

  private async appel<T>(methode: string, corps: unknown, signal?: AbortSignal): Promise<T> {
    const r = await this.f(`https://api.telegram.org/bot${this.token}/${methode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
      signal,
    });
    const json = (await r.json().catch(() => null)) as { ok: boolean; result: T; description?: string } | null;
    // Le message d'erreur ne contient jamais le token (seulement la méthode et la description de Telegram).
    if (!json?.ok) throw new Error(`Telegram ${methode} : ${json?.description ?? `HTTP ${r.status}`}`);
    return json.result;
  }

  async envoyer(chatId: number, texte: string, boutons?: Bouton[]) {
    const morceaux = decouper(texte);
    let dernier = 0;
    for (let i = 0; i < morceaux.length; i++) {
      const avecBoutons = boutons && i === morceaux.length - 1;
      const r = await this.appel<{ message_id: number }>("sendMessage", {
        chat_id: chatId,
        text: morceaux[i],
        link_preview_options: { is_disabled: true },
        ...(avecBoutons ? { reply_markup: { inline_keyboard: [boutons.map((b) => ({ text: b.texte, callback_data: b.donnee }))] } } : {}),
      });
      dernier = r.message_id;
    }
    return dernier;
  }

  async modifier(chatId: number, messageId: number, texte: string) {
    await this.appel("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: decouper(texte)[0],
      link_preview_options: { is_disabled: true },
    });
  }

  async repondreBouton(callbackId: string, texte?: string) {
    await this.appel("answerCallbackQuery", { callback_query_id: callbackId, ...(texte ? { text: texte } : {}) });
  }

  async definirCommandes(commandes: { commande: string; description: string }[]) {
    await this.appel("setMyCommands", { commands: commandes.map((c) => ({ command: c.commande, description: c.description })) });
    await this.appel("setChatMenuButton", { menu_button: { type: "commands" } });
  }

  async ecrit(chatId: number) {
    await this.appel("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
  }

  async telechargerPhoto(fileId: string) {
    const f = await this.appel<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
    if (!f.file_path) throw new Error("Telegram getFile : fichier indisponible");
    if ((f.file_size ?? 0) > TAILLE_MAX_PHOTO) throw new Error("image trop lourde (5 Mo au plus)");
    const r = await this.f(`https://api.telegram.org/file/bot${this.token}/${f.file_path}`);
    if (!r.ok) throw new Error(`Telegram fichier : HTTP ${r.status}`);
    const octets = Buffer.from(await r.arrayBuffer());
    if (octets.length > TAILLE_MAX_PHOTO) throw new Error("image trop lourde (5 Mo au plus)");
    return octets.toString("base64");
  }

  async recevoir(offset: number, attenteSecondes: number, signal?: AbortSignal) {
    return this.appel<MiseAJour[]>(
      "getUpdates",
      { offset, timeout: attenteSecondes, allowed_updates: ["message", "callback_query"] },
      signal,
    );
  }
}
