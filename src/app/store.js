// Base de l'artifact (capacité db). Collections plates, lisibles par Claude via ArtifactData :
//   cours/{sigle}                 { nom, couleur, session, debutSession?, ordre }
//   chapitres/{sigle__c5}         { cours, num, titre, ordre }
//   objectifs/{sigle__c5__o3}     { cours, chapitre, texte, statut, poids, dernierePratique, source, pages, maj }
//   echeances/{sigle__id}         { cours, type, titre, date, heure?, chapitres?, effortHeures?, eventId? }
//   sources/{id}                  { cours, type, titre, assetId?, pages?, chapitres }
//   seances/{eventId}             { cours, obj, echeance?, statut, date, minutes, prevuMin, note, commentaire?, titre, tache?, projet?, tag? }

//   projets, tags, taches, ecarts : voir projets.js (docs/DESIGN.md §10.5)
//   plan/{id}, capacite/{jour} et echeances.phases : voir jauge.js (§13.6)
//   plansCours/{sigle__AAAA-MM-JJ__HHMM} { cours, date, debut, chapitre?, matiere?, presence? } : voir horaire.js (§12.3)

export const COLLECTIONS = ["cours", "chapitres", "objectifs", "echeances", "sources", "seances", "projets", "tags", "taches", "ecarts", "plansCours", "plan", "capacite"];

export class Store {
  constructor(db, onChange) {
    this.db = db;
    this.onChange = onChange;
    this.data = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
    this.loaded = new Set();
    this.error = null;
    this.unsubs = [];
  }

  start() {
    const timer = setTimeout(() => {
      if (this.loaded.size < COLLECTIONS.length && !this.error) {
        this.error = { code: "timeout", message: "La base ne répond pas." };
        this.onChange();
      }
    }, 10000);
    for (const c of COLLECTIONS) {
      this.unsubs.push(
        this.db.collection(c).onSnapshot(
          (snap) => {
            this.data[c] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            this.loaded.add(c);
            if (this.loaded.size === COLLECTIONS.length) clearTimeout(timer);
            if (this.error?.code === "timeout") this.error = null;
            this.onChange();
          },
          (e) => {
            clearTimeout(timer);
            this.error = e;
            this.onChange();
          },
        ),
      );
    }
  }

  get ready() {
    return this.loaded.size === COLLECTIONS.length;
  }

  set(path, data) {
    return this.db.doc(path).set({ ...data, maj: new Date().toISOString() });
  }

  delete(path) {
    return this.db.doc(path).delete();
  }

  update(path, data) {
    return this.db.doc(path).update({ ...data, maj: new Date().toISOString() });
  }
}

/** Id de document sûr à partir d'un texte libre. */
export function slug(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "x";
}
