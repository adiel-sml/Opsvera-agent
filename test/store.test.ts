// Même contrat pour les deux bases. PostgreSQL n'est testé que si TEST_DATABASE_URL est fournie
// (base jetable : ses tables sont vidées).
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import pg from "pg";
import { MemoireStore, PgStore, type Store } from "../src/db/store.js";

function contrat(nom: string, fabrique: () => Promise<Store>) {
  describe(nom, () => {
    test("prospects et liste d'opposition", async () => {
      const s = await fabrique();
      await s.enregistrerProspect({ siren: "111", nom: "Dupont", email: "a@b.fr", statut: "propose", approbation_id: 7, details: { source: "x" } });
      await s.enregistrerProspect({ siren: "222", nom: "Toits", statut: "sans_email", details: { raison: "rien" } });
      await s.enregistrerProspect({ siren: "111", nom: "Dupont", statut: "envoye", details: { ouvert: false } });
      const p = (await s.listerProspects()).find((x) => x.siren === "111")!;
      assert.deepEqual([p.statut, p.email, p.approbation_id, p.details], ["envoye", "a@b.fr", 7, { source: "x", ouvert: false }]);
      assert.deepEqual([...(await s.sirensConnus(["111", "333", "222"]))].sort(), ["111", "222"]);
      assert.deepEqual([...(await s.sirensConnus([]))], []);
      await s.ajouterOpposition(" A@B.fr ");
      await s.ajouterOpposition("a@b.fr");
      assert.equal(await s.estOppose("a@B.FR"), true);
      assert.equal(await s.estOppose("c@d.fr"), false);
    });

    test("tâches : création, mise à jour, filtre", async () => {
      const s = await fabrique();
      const t = await s.creerTache({ titre: "A", agent: "finance" });
      await s.creerTache({ titre: "B" });
      assert.equal(t.statut, "a_faire");
      const maj = await s.majTache(t.id, { statut: "en_cours" });
      assert.equal(maj!.statut, "en_cours");
      assert.equal(maj!.titre, "A");
      assert.equal(await s.majTache(9999, { statut: "terminee" }), null);
      const enCours = await s.listerTaches({ statut: "en_cours" });
      assert.deepEqual(enCours.map((x) => x.titre), ["A"]);
      assert.deepEqual((await s.listerTaches()).map((x) => x.titre), ["B", "A"]);
      assert.equal((await s.getTache(t.id))!.statut, "en_cours");
      assert.equal(await s.getTache(9999), null);
    });

    test("approbations : une décision, puis une exécution, jamais deux", async () => {
      const s = await fabrique();
      const a = await s.creerApprobation({ agent: "directeur", type_action: "envoyer_email", contenu: { a: 1 } });
      assert.equal(a.statut, "en_attente");
      assert.deepEqual(a.contenu, { a: 1 });
      assert.equal(await s.terminerExecution(a.id, "executee", {}), null, "pas d'exécution sans validation");
      assert.equal((await s.decider(a.id, "validee"))!.statut, "validee");
      assert.equal(await s.decider(a.id, "refusee"), null);
      assert.deepEqual((await s.terminerExecution(a.id, "executee", { ok: true }))!.resultat, { ok: true });
      assert.equal(await s.terminerExecution(a.id, "executee", {}), null);
      assert.equal((await s.listerApprobations("executee")).length, 1);
    });

    test("journal et coût du jour", async () => {
      const s = await fabrique();
      await s.journaliser({ agent: "directeur", type: "appel_ia", cout_usd: 0.25, contenu: { x: 1 } });
      await s.journaliser({ agent: "directeur", type: "appel_ia", cout_usd: 0.125 });
      assert.ok(Math.abs((await s.coutDuJour()) - 0.375) < 1e-9);
    });

    test("connaissances : création, remplacement, suppression", async () => {
      const s = await fabrique();
      await s.enregistrerConnaissance("B", "deux");
      await s.enregistrerConnaissance("A", "un");
      await s.enregistrerConnaissance("A", "un bis");
      assert.deepEqual((await s.listerConnaissances()).map((c) => [c.sujet, c.contenu]), [["A", "un bis"], ["B", "deux"]]);
      await s.enregistrerConnaissance("B", "");
      assert.deepEqual((await s.listerConnaissances()).map((c) => c.sujet), ["A"]);
    });

    test("échanges et paramètres", async () => {
      const s = await fabrique();
      for (const t of ["1", "2", "3"]) await s.ajouterEchange("adiel", t);
      assert.deepEqual((await s.derniersEchanges(2)).map((e) => e.texte), ["2", "3"]);
      assert.equal(await s.getParametre("p"), null);
      await s.setParametre("p", 42);
      await s.setParametre("p", 43);
      assert.equal(await s.getParametre<number>("p"), 43);
    });

    test("tableau : journal filtré, dépense par jour, propositions, paramètres expirés", async () => {
      const s = await fabrique();
      await s.journaliser({ agent: "directeur", type: "appel_ia", cout_usd: 0.25, contenu: { modele: "m" } });
      await s.journaliser({ agent: "finance", type: "appel_ia", cout_usd: 0.05 });
      await s.journaliser({ agent: "directeur", type: "erreur", contenu: { erreur: "x" } });
      const tout = await s.listerJournal();
      assert.deepEqual(tout.map((l) => l.type), ["erreur", "appel_ia", "appel_ia"]);
      assert.equal(typeof tout[0].id, "number");
      assert.deepEqual((await s.listerJournal({ agent: "directeur", type: "appel_ia" })).map((l) => l.cout_usd), [0.25]);
      assert.equal((await s.listerJournal({ limite: 1 })).length, 1);
      const couts = await s.coutsParJour(new Date(Date.now() - 86_400_000));
      assert.deepEqual(couts.map((c) => [c.agent, Math.round(c.cout * 100)]), [["directeur", 25], ["finance", 5]]);
      assert.match(couts[0].jour, /^\d{4}-\d{2}-\d{2}$/);

      await s.creerApprobation({ agent: "commercial", type_action: "envoyer_email", contenu: { a: 1 } });
      await s.creerApprobation({ agent: "commercial", type_action: "envoyer_email", contenu: { a: 2 } });
      assert.deepEqual((await s.dernieresApprobations(5)).map((a) => (a.contenu as { a: number }).a), [2, 1]);

      await s.setParametre("acces:lien:1", { expire: 1000 });
      await s.setParametre("acces:lien:2", { expire: 5000 });
      await s.setParametre("autre", { expire: 1000 });
      assert.equal(await s.supprimerParametresExpires("acces:", 2000), 1);
      assert.equal(await s.getParametre("acces:lien:1"), null);
      assert.deepEqual(await s.getParametre("acces:lien:2"), { expire: 5000 });
      assert.deepEqual(await s.getParametre("autre"), { expire: 1000 });
      await s.supprimerParametre("autre");
      assert.equal(await s.getParametre("autre"), null);
    });

    test("purge : rien avant la limite, tout après sauf notes et propositions en attente", async () => {
      const s = await fabrique();
      const t = await s.creerTache({ titre: "Message", source: "formulaire" });
      await s.creerApprobation({ tache_id: t.id, agent: "commercial", type_action: "envoyer_email", contenu: {} });
      const a2 = await s.creerApprobation({ tache_id: t.id, agent: "commercial", type_action: "envoyer_email", contenu: {} });
      await s.decider(a2.id, "refusee");
      await s.journaliser({ tache_id: t.id, agent: "x", type: "info" });
      await s.ajouterEchange("adiel", "bonjour");
      await s.enregistrerConnaissance("Clients", "note");

      assert.deepEqual(await s.purger(new Date(Date.now() - 86_400_000)), { taches: 0, journal: 0, approbations: 0, echanges: 0, prospects: 0 });
      assert.deepEqual(await s.purger(new Date(Date.now() + 86_400_000)), { taches: 1, journal: 1, approbations: 1, echanges: 1, prospects: 0 });
      assert.deepEqual(await s.listerTaches(), []);
      const restantes = await s.listerApprobations("en_attente");
      assert.equal(restantes.length, 1);
      assert.equal(restantes[0].tache_id, null);
      assert.equal((await s.listerConnaissances()).length, 1);
      assert.deepEqual(await s.derniersEchanges(5), []);
    });
  });
}

contrat("MemoireStore", async () => new MemoireStore());

const url = process.env.TEST_DATABASE_URL;
if (url) {
  const ouverts: PgStore[] = [];
  contrat("PgStore", async () => {
    const s = new PgStore(url);
    await s.initialiser();
    await s.initialiser(); // le schéma peut être rejoué
    const c = new pg.Client(url);
    await c.connect();
    await c.query("TRUNCATE taches, journal, approbations, echanges, parametres, connaissances, prospects, opposition RESTART IDENTITY CASCADE");
    await c.end();
    ouverts.push(s);
    return s;
  });
  after(async () => { await Promise.all(ouverts.map((s) => s.fermer())); });
} else {
  test("PgStore", { skip: "TEST_DATABASE_URL non définie" }, () => {});
}
