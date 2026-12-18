import assert from "node:assert/strict";
import { test } from "node:test";
import { executerAgent } from "../src/agents/boucle.js";
import { CONNAISSANCES_OPSVERA, connaissancesActuelles, FICHES_INITIALES } from "../src/agents/connaissances.js";
import { directeur } from "../src/agents/directeur.js";
import { Bot } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import { GitHubLecture } from "../src/github.js";
import { creerVeille, extraire, problemesFiche, resumeVeille, type Suivi } from "../src/veille.js";
import { appelOutil, FauxClaude, FauxTelegram, msg, texte } from "./aides.js";

const FICHE = `# Ça Joue (cajoue.opsvera.fr) : en ligne\n\n${"Jeux de soirée. ".repeat(20)}\nNouveau jeu : Le Grand Bluff.`;

/** Faux GitHub : un dépôt, une liste de commits modifiable, des fichiers. */
function fauxGitHub(fichiers: Record<string, string>) {
  const etat = { commits: [{ sha: "c2", commit: { message: "Ajoute Le Grand Bluff\n\nDétails", author: { date: "2026-12-17T10:00:00Z" } } },
    { sha: "c1", commit: { message: "Premier commit", author: { date: "2026-12-01T10:00:00Z" } } }] };
  const appels: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    appels.push({ url, init });
    const u = new URL(url);
    if (u.pathname.endsWith("/commits")) {
      const n = Number(u.searchParams.get("per_page"));
      return new Response(JSON.stringify(etat.commits.slice(0, n)), { status: 200 });
    }
    const chemin = decodeURIComponent(u.pathname.split("/contents/")[1] ?? "");
    if (chemin in fichiers) return new Response(fichiers[chemin], { status: 200 });
    return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
  }) as unknown as typeof fetch;
  return { github: new GitHubLecture("jeton", f), etat, appels };
}

const SUIVI: Partial<Record<"Ça Joue", Suivi>> = {
  "Ça Joue": {
    depot: "adiel-sml/ca-joue",
    sources: [
      { chemin: "src/content.js", entre: ["export const GAMES = [", "];"], note: "liste des jeux" },
      { chemin: "public/absent.html" },
    ],
  },
};

test("extraire : passage entre repères, lignes choisies, HTML sans balises, taille limitée", () => {
  const code = `import x;\nexport const GAMES = [\n {id:"a"},\n];\nconst autre = 1;`;
  assert.equal(extraire(code, { chemin: "c.js", entre: ["export const GAMES = [", "];"] }), `export const GAMES = [\n {id:"a"},\n];`);
  assert.match(extraire(code, { chemin: "c.js", entre: ["NULLE PART", "]"] }), /introuvable/);
  assert.equal(extraire("a JEUX_PLUS\nb\nc JEUX_PLUS", { chemin: "m.js", lignes: /JEUX_PLUS/ }), "a JEUX_PLUS\nc JEUX_PLUS");
  assert.equal(extraire("<p>Prix : <b>2,99 €</b></p><script>x()</script>", { chemin: "cgv.html" }).trim(), "Prix : 2,99 €");
  assert.match(extraire("x".repeat(30_000), { chemin: "gros.js" }), /\(… coupé\)$/);
});

test("fiche : titre, longueur et clés secrètes vérifiés", () => {
  assert.deepEqual(problemesFiche(FICHE, "Ça Joue"), []);
  assert.equal(problemesFiche(FICHE, "FlashDevis").length, 1);
  assert.equal(problemesFiche("# Ça Joue\ncourt", "Ça Joue").length, 1);
  assert.equal(problemesFiche(`${FICHE}\nsk_live_abcdef`, "Ça Joue").length, 1);
});

test("veille : relit le code, enregistre la fiche, la donne aux agents, puis ne relit que s'il y a du nouveau", async () => {
  const store = new MemoireStore();
  const { github, etat, appels } = fauxGitHub({ "src/content.js": `x\nexport const GAMES = [\n {id:"bluff",name:"Le Grand Bluff"},\n];\ny` });
  const ia = new FauxClaude([
    appelOutil("enregistrer_fiche", { fiche: "# FlashDevis mauvais titre", changements: [] }),
    appelOutil("enregistrer_fiche", { fiche: FICHE, changements: ["Nouveau jeu : Le Grand Bluff"] }),
    texte("Fait."),
  ]);
  const veille = creerVeille({ ia, store, github, modele: "claude-sonnet-5-5", effort: "medium", limites: { budgetJourUsd: 1, maxTours: 6 }, suivis: SUIVI });

  const bilans = await veille();
  assert.deepEqual(bilans, [{ appli: "Ça Joue", statut: "mise_a_jour", changements: ["Nouveau jeu : Le Grand Bluff"] }]);
  const entree = String(ia.requetes[0].messages[0].content);
  assert.match(entree, /<fiche_actuelle>\n# Ça Joue/);
  assert.match(entree, /- 2026-12-17 Ajoute Le Grand Bluff\n- 2026-12-01 Premier commit/);
  assert.match(entree, /<fichier chemin="src\/content\.js" note="liste des jeux">\nexport const GAMES = \[\n \{id:"bluff",name:"Le Grand Bluff"\},\n\];\n<\/fichier>/);
  assert.match(entree, /<fichier chemin="public\/absent\.html">\n\(illisible : GitHub 404/);
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /Fiche refusée : la fiche doit commencer par « # Ça Joue »/);
  for (const a of appels) assert.equal((a.init.headers as Record<string, string>).authorization, "Bearer jeton");

  // Les agents reçoivent la fiche à jour, à la place de celle de départ.
  const savoir = await connaissancesActuelles(store);
  assert.match(savoir, /Le Grand Bluff/);
  assert.ok(!savoir.includes(FICHES_INITIALES["Ça Joue"]));
  assert.ok(savoir.includes(FICHES_INITIALES.FlashDevis));
  const iaDir = new FauxClaude([texte("ok")]);
  await executerAgent({
    ia: iaDir, store, agent: directeur("claude-opus-5-5", "medium"), entree: "Quoi de neuf ?",
    limites: { budgetJourUsd: 1, maxTours: 2 }, notifierApprobation: async () => {},
  });
  assert.match(iaDir.requetes[0].system, /Le Grand Bluff/);
  assert.ok(!iaDir.requetes[0].system.includes("{{CONNAISSANCES_OPSVERA}}"));

  // Pas de nouveau commit : rien n'est relu, Claude n'est pas appelé.
  const nbAppelsIa = ia.requetes.length;
  assert.deepEqual(await veille(), [{ appli: "Ça Joue", statut: "a_jour", changements: [] }]);
  assert.equal(ia.requetes.length, nbAppelsIa);

  // Nouveau commit : seuls les commits depuis la dernière fois sont donnés.
  etat.commits.unshift({ sha: "c3", commit: { message: "Corrige un texte", author: { date: "2026-12-18T09:00:00Z" } } });
  const ia2 = new FauxClaude([appelOutil("enregistrer_fiche", { fiche: FICHE, changements: [] }), texte("ok")]);
  const veille2 = creerVeille({ ia: ia2, store, github, modele: "m", effort: "medium", limites: { budgetJourUsd: 1, maxTours: 4 }, suivis: SUIVI });
  await veille2();
  const entree2 = String(ia2.requetes[0].messages[0].content);
  assert.match(entree2, /Commits depuis la dernière mise à jour/);
  assert.match(entree2, /Corrige un texte/);
  assert.doesNotMatch(entree2, /Ajoute Le Grand Bluff/);
  assert.equal((await store.getParametre<{ sha: string }>("fiche:Ça Joue"))?.sha, "c3");
});

test("veille : erreurs (jeton absent, GitHub refuse, aucune fiche proposée)", async () => {
  const store = new MemoireStore();
  const sans = creerVeille({ ia: new FauxClaude([]), store, modele: "m", effort: "medium", limites: { budgetJourUsd: 1, maxTours: 2 } });
  await assert.rejects(sans(), /GITHUB_TOKEN absente/);

  const refus = (async () => new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 })) as unknown as typeof fetch;
  const v = creerVeille({ ia: new FauxClaude([]), store, github: new GitHubLecture("x", refus), modele: "m", effort: "medium", limites: { budgetJourUsd: 1, maxTours: 2 }, suivis: SUIVI });
  const [b] = await v();
  assert.equal(b.statut, "erreur");
  assert.match(b.erreur!, /GitHub 401.*Bad credentials/);

  const { github } = fauxGitHub({});
  const muet = creerVeille({ ia: new FauxClaude([texte("Je ne sais pas.")]), store, github, modele: "m", effort: "medium", limites: { budgetJourUsd: 1, maxTours: 2 }, suivis: SUIVI });
  const [b2] = await muet();
  assert.equal(b2.statut, "erreur");
  assert.match(b2.erreur!, /aucune fiche proposée/);
  assert.equal(await store.getParametre("fiche:Ça Joue"), null, "la fiche de départ reste en place");
  assert.equal(await connaissancesActuelles(store), CONNAISSANCES_OPSVERA);
});

test("compte rendu de la veille", () => {
  assert.equal(resumeVeille([{ appli: "Ça Joue", statut: "a_jour", changements: [] }]), null);
  assert.equal(
    resumeVeille([
      { appli: "Ça Joue", statut: "mise_a_jour", changements: ["Nouveau jeu : Le Grand Bluff"] },
      { appli: "SplitEase", statut: "erreur", changements: [], erreur: "GitHub 404" },
      { appli: "FlashDevis", statut: "a_jour", changements: [] },
    ], true),
    "🔄 Connaissances des agents, relues dans le code :\n\nÇa Joue :\n- Nouveau jeu : Le Grand Bluff\n\n⚠️ SplitEase : pas pu relire le code (GitHub 404).\n\nFlashDevis : rien de nouveau dans le code.",
  );
});

test("commande /actualiser", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, gererDemande: async () => "x",
    actualiser: async () => "🔄 fait", proprietaireFixe: 42, budgetJourUsd: 1,
  });
  await bot.traiter(msg(42, "/actualiser"));
  assert.deepEqual(api.envois.map((e) => e.texte), ["Je relis le code des applis, ça prend une à deux minutes…", "🔄 fait"]);
});
