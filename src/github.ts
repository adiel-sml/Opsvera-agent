// Lecture seule des dépôts GitHub des applis, pour tenir à jour les connaissances des agents.
// Uniquement des requêtes GET, avec un jeton en lecture seule (accès « Contents : Read-only » aux dépôts des applis).

export interface Commit {
  sha: string;
  date: string;
  message: string;
}

export class GitHubLecture {
  constructor(
    private jeton: string,
    private f: typeof fetch = fetch,
  ) {}

  private async get(chemin: string, brut = false): Promise<Response> {
    const r = await this.f(`https://api.github.com/${chemin}`, {
      headers: {
        authorization: `Bearer ${this.jeton}`,
        accept: brut ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "opsvera-hub",
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) {
      const corps = (await r.json().catch(() => ({}))) as { message?: string };
      throw new Error(`GitHub ${r.status} sur ${chemin.split("?")[0]} : ${corps.message ?? "erreur inconnue"}`);
    }
    return r;
  }

  /** Les derniers commits de la branche principale, du plus récent au plus ancien. */
  async commits(depot: string, nombre = 30): Promise<Commit[]> {
    const liste = (await (await this.get(`repos/${depot}/commits?per_page=${nombre}`)).json()) as {
      sha: string;
      commit: { message: string; author?: { date?: string } };
    }[];
    return liste.map((c) => ({
      sha: c.sha,
      date: (c.commit.author?.date ?? "").slice(0, 10),
      message: c.commit.message.split("\n")[0].slice(0, 200),
    }));
  }

  /** Le contenu d'un fichier de la branche principale. */
  async fichier(depot: string, chemin: string): Promise<string> {
    const encode = chemin.split("/").map(encodeURIComponent).join("/");
    return (await this.get(`repos/${depot}/contents/${encode}`, true)).text();
  }
}
