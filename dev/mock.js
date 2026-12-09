// Simulation locale de window.claude (db, mcp Google Calendar, sample, user) pour développer
// et faire des captures hors de claude.ai. Données d'EXEMPLE seulement : jamais publiées.
(function () {
  const pad = (n) => String(n).padStart(2, "0");
  const D = (day, hm) => `2026-${day}T${hm}:00-05:00`;
  const tag = (s) => `[sd] ${s}`;
  let events = [
    { id: "e1", summary: "Ch. 5 Réponse en fréquence", start: D("11-30", "09:00"), end: D("11-30", "10:30"), d: tag("type=etude cours=GEL-2001 obj=GEL-2001/c5/o1 statut=depasse fin=11:00 note=difficile") },
    { id: "e2", summary: "Labo 4 — Filtres actifs", start: D("11-30", "13:30"), end: D("11-30", "16:20"), loc: "PLT-1120", d: tag("type=labo cours=GEL-2001") },
    { id: "e3", summary: "Ch. 4 Laplace", start: D("11-30", "19:00"), end: D("11-30", "20:30"), d: tag("type=etude cours=MAT-1900 obj=MAT-1900/c4/o9 echeance=MAT-1900/partiel-2 statut=partiel fin=20:00 note=correct") },
    { id: "e4", summary: "TP2 — Parseur JSON", start: D("12-01", "13:00"), end: D("12-01", "15:00"), d: tag("type=tp cours=IFT-1004 echeance=IFT-1004/tp2") },
    { id: "e5", summary: "Ch. 5 Séries de Fourier", start: D("12-01", "18:30"), end: D("12-01", "20:00"), d: tag("type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 echeance=MAT-1900/partiel-2 statut=planifie") + "\n----\nSéries de Fourier : coefficients, Parseval." },
    { id: "e6", summary: "Ch. 6 Équations aux dérivées partielles", start: D("12-02", "10:00"), end: D("12-02", "12:00"), d: tag("type=etude cours=MAT-1900 obj=MAT-1900/c6/o1 echeance=MAT-1900/partiel-2") },
    { id: "e7", summary: "Labo 5 — Listes chaînées", start: D("12-02", "14:00"), end: D("12-02", "16:00"), d: tag("type=labo cours=IFT-1004") },
    { id: "e8", summary: "Rapport labo 3", allDay: "2026-12-02", d: tag("type=remise cours=GEL-2001 echeance=GEL-2001/rapport-labo-3") },
    { id: "e9", summary: "Révision partiel — exercices types", start: D("12-03", "09:00"), end: D("12-03", "11:00"), d: tag("type=etude cours=MAT-1900 echeance=MAT-1900/partiel-2") },
    { id: "e10", summary: "Projet — Amplificateur audio", start: D("12-03", "13:30"), end: D("12-03", "16:00"), d: tag("type=tp cours=GEL-2001") },
    { id: "e11", summary: "Examen partiel 2", start: D("12-04", "09:00"), end: D("12-04", "11:50"), loc: "VCH-2830", d: tag("type=examen cours=MAT-1900 echeance=MAT-1900/partiel-2") },
    { id: "e12", summary: "TP2 — Tests unitaires", start: D("12-04", "14:00"), end: D("12-04", "16:00"), d: tag("type=tp cours=IFT-1004 echeance=IFT-1004/tp2") },
    { id: "e13", summary: "Ch. 6 Diagrammes de Bode", start: D("12-05", "10:00"), end: D("12-05", "12:00"), d: tag("type=etude cours=GEL-2001 obj=GEL-2001/c6/o1") },
    { id: "e14", summary: "TP2", allDay: "2026-12-06", d: tag("type=remise cours=IFT-1004 echeance=IFT-1004/tp2") },
    { id: "e15", summary: "Ch. 3 Récursivité", start: D("12-06", "14:00"), end: D("12-06", "15:30"), d: tag("type=etude cours=IFT-1004 obj=IFT-1004/c3/o1") },
    { id: "e16", summary: "TP2 — Lecture", start: D("11-28", "13:00"), end: D("11-28", "15:15"), d: tag("type=tp cours=IFT-1004 echeance=IFT-1004/tp2 statut=complet") },
    { id: "e18", summary: "Examen bidon", start: D("12-03", "18:00"), end: D("12-03", "19:00"), d: tag("type=examen cours=IFT-1004") },
    { id: "t1", summary: "Lexer", start: D("12-03", "19:00"), end: D("12-03", "20:00"), d: tag("type=tp cours=IFT-1004 projet=tp2 tache=lexer statut=planifie") },
    { id: "t2", summary: "Parseur récursif", start: D("12-05", "13:00"), end: D("12-05", "15:30"), d: tag("type=tp cours=IFT-1004 projet=tp2 tache=parseur statut=planifie") },
    { id: "t3", summary: "Boîtes", start: D("12-05", "17:00"), end: D("12-05", "19:00"), d: tag("type=tp tag=perso projet=demenagement tache=boites statut=planifie") },
    { id: "t4", summary: "Montage", start: D("12-04", "17:00"), end: D("12-04", "19:00"), d: tag("type=tp cours=GEL-2001 projet=ampli tache=montage statut=planifie") },
    { id: "e17", summary: "Rendez-vous dentiste", start: D("12-05", "15:00"), end: D("12-05", "16:00"), d: "" },
  ];
  const toG = (e) => ({
    id: e.id, summary: e.summary, description: e.d, location: e.loc, status: "confirmed",
    start: e.allDay ? { date: e.allDay } : { dateTime: e.start }, end: e.allDay ? { date: nextDay(e.allDay) } : { dateTime: e.end },
  });
  function nextDay(s) { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

  const watchers = new Set();
  function list(input) {
    const a = new Date(input.startTime), b = new Date(input.endTime);
    return { events: events.map(toG).filter((g) => { const s = new Date(g.start.dateTime || g.start.date + "T00:00:00"); return s >= a && s < b; }) };
  }
  const deliver = () => watchers.forEach((w) => setTimeout(() => w.handler({ type: "data", result: { payload: list(w.input) } }), 30));
  const mcp = {
    async callTool(server, tool, input) {
      if (tool === "list_calendars") return { payload: { calendars: [{ id: "sd@group.calendar.google.com", summary: "SchoolDashboard" }] } };
      if (tool === "list_events") return { payload: list(input) };
      if (tool === "update_event") {
        const e = events.find((x) => x.id === input.eventId);
        if (input.description !== undefined) e.d = input.description;
        if (input.summary) e.summary = input.summary;
        if (input.location !== undefined) e.loc = input.location;
        if (input.startTime) {
          if (input.allDay) { e.allDay = input.startTime.slice(0, 10); delete e.start; delete e.end; }
          else { delete e.allDay; e.start = input.startTime + "-05:00"; e.end = input.endTime + "-05:00"; }
        }
        return { payload: toG(e) };
      }
      if (tool === "delete_event") { events = events.filter((x) => x.id !== input.eventId); return { payload: {} }; }
      if (tool === "create_event") {
        const id = "n" + Math.random().toString(36).slice(2, 8);
        const e = input.allDay ? { id, summary: input.summary, allDay: input.startTime.slice(0, 10), d: input.description } : { id, summary: input.summary, start: input.startTime + "-05:00", end: input.endTime + "-05:00", loc: input.location, d: input.description };
        events.push(e);
        return { payload: toG(e) };
      }
      throw { code: "tool_error", message: "outil inconnu" };
    },
    watchTool(server, tool, input, handler) {
      const w = { input, handler };
      watchers.add(w);
      setTimeout(() => handler({ type: "data", result: { payload: list(input) } }), 50);
      return () => watchers.delete(w);
    },
    async invalidate() { deliver(); },
  };

  /* ---------------- db */
  const docs = new Map();
  const subs = new Set();
  const put = (path, data) => { docs.set(path, data); subs.forEach((s) => s.fire()); };
  function coll(name) {
    return {
      onSnapshot(next) {
        const s = { fire: () => setTimeout(() => next({ docs: [...docs].filter(([p]) => p.split("/")[0] === name && p.split("/").length === 2).map(([p, d]) => ({ id: p.split("/")[1], data: () => d })) }), 10) };
        subs.add(s); s.fire();
        return () => subs.delete(s);
      },
    };
  }
  const db = {
    collection: coll,
    doc(path) {
      return {
        async set(d) { put(path, { ...d }); },
        async update(d) { put(path, { ...(docs.get(path) || {}), ...d }); },
        async delete() { docs.delete(path); subs.forEach((s) => s.fire()); },
        async get() { return { exists: docs.has(path), data: () => docs.get(path) }; },
      };
    },
  };
  const seed = {
    "cours/GEL-2001": { nom: "Circuits II", couleur: "#6fa8dc", session: "A2026", debutSession: "2026-09-02", ordre: 1, presence: "non",
      horaire: [{ jour: 2, debut: "15:30", fin: "17:20", local: "PLT-2501", type: "theorie" }, { jour: 4, debut: "09:30", fin: "11:20", local: "PLT-2501", type: "theorie" }] },
    "cours/MAT-1900": { nom: "Mathématiques de l'ingénieur", couleur: "#c586c0", session: "A2026", debutSession: "2026-09-02", finSession: "2026-12-16", ordre: 0, presence: "non",
      horaire: [{ jour: 1, debut: "08:30", fin: "11:20", local: "VCH-2830", type: "theorie" }, { jour: 3, debut: "08:00", fin: "09:50", local: "VCH-2830", type: "theorie" }],
      sansCours: ["2026-10-12..2026-10-16"] },
    "cours/IFT-1004": { nom: "Programmation", couleur: "#9ccc65", session: "A2026", debutSession: "2026-09-02", ordre: 2, presence: "oui",
      horaire: [{ jour: 1, debut: "16:30", fin: "18:20", local: "PLT-3775", type: "theorie" }, { jour: 5, debut: "16:30", fin: "18:20", local: "PLT-3775", type: "theorie" }] },
    "chapitres/MAT-1900__c4": { cours: "MAT-1900", num: 4, titre: "Transformée de Laplace", ordre: 4 },
    "chapitres/MAT-1900__c5": { cours: "MAT-1900", num: 5, titre: "Séries de Fourier", ordre: 5 },
    "chapitres/MAT-1900__c6": { cours: "MAT-1900", num: 6, titre: "Équations aux dérivées partielles", ordre: 6 },
    "chapitres/GEL-2001__c4": { cours: "GEL-2001", num: 4, titre: "Filtres actifs", ordre: 4 },
    "chapitres/GEL-2001__c5": { cours: "GEL-2001", num: 5, titre: "Réponse en fréquence", ordre: 5 },
    "chapitres/GEL-2001__c6": { cours: "GEL-2001", num: 6, titre: "Diagrammes de Bode", ordre: 6 },
    "chapitres/IFT-1004__c2": { cours: "IFT-1004", num: 2, titre: "Listes chaînées", ordre: 2 },
    "chapitres/IFT-1004__c3": { cours: "IFT-1004", num: 3, titre: "Récursivité", ordre: 3 },
    "echeances/MAT-1900__partiel-2": { cours: "MAT-1900", type: "examen", titre: "Partiel 2", date: "2026-12-04", heure: "09:00", chapitres: ["c4", "c5", "c6"], eventId: "e11" },
    "echeances/MAT-1900__mini-projet": { cours: "MAT-1900", type: "projet", titre: "Mini-projet — Filtrage", date: "2026-12-11", effortHeures: 8 },
    "echeances/MAT-1900__final": { cours: "MAT-1900", type: "examen", titre: "Examen final", date: "2026-12-16", heure: "09:00", chapitres: [] },
    "echeances/GEL-2001__rapport-labo-3": { cours: "GEL-2001", type: "labo", titre: "Rapport labo 3", date: "2026-12-02", effortHeures: 3 },
    "echeances/GEL-2001__final": { cours: "GEL-2001", type: "examen", titre: "Examen final", date: "2026-12-14", heure: "13:30", chapitres: [] },
    "echeances/IFT-1004__tp2": { cours: "IFT-1004", type: "tp", titre: "TP2 — Parseur JSON", date: "2026-12-06", effortHeures: 6 },
    "echeances/IFT-1004__final": { cours: "IFT-1004", type: "examen", titre: "Examen final", date: "2026-12-18", heure: "09:00", chapitres: [] },
  };
  const obj = (cours, c, n, texte, statut, jours, poids = 2) => {
    seed[`objectifs/${cours}__${c}__o${n}`] = { cours, chapitre: c, texte, statut, poids, dernierePratique: jours === null ? null : new Date(Date.parse("2026-12-01T01:00:00-05:00") - jours * 86400000).toISOString() };
  };
  obj("MAT-1900", "c4", 9, "Théorème de la valeur finale", "encours", 0);
  obj("MAT-1900", "c4", 1, "Calculer une transformée de Laplace usuelle", "maitrise", 18);
  obj("MAT-1900", "c4", 2, "Inverser par fractions partielles", "maitrise", 18);
  obj("MAT-1900", "c5", 1, "Reconnaître une fonction périodique et sa période", "maitrise", 16, 1);
  obj("MAT-1900", "c5", 2, "Exploiter la parité pour simplifier les coefficients", "maitrise", 5);
  obj("MAT-1900", "c5", 3, "Calculer les coefficients d'une série de Fourier", "encours", 1, 3);
  obj("MAT-1900", "c5", 4, "Appliquer le théorème de Parseval", "afaire", null);
  obj("MAT-1900", "c5", 5, "Forme complexe de la série", "afaire", null);
  obj("MAT-1900", "c6", 1, "Séparer les variables pour l'équation de la chaleur", "encours", 3, 3);
  obj("MAT-1900", "c6", 2, "Classer une EDP linéaire d'ordre 2", "afaire", null, 1);
  obj("GEL-2001", "c4", 1, "Théorème de Thévenin en régime AC", "encours", 25);
  obj("GEL-2001", "c4", 2, "Ampli-op inverseur, gain", "maitrise", 6);
  obj("GEL-2001", "c5", 1, "Tracer le module d'une fonction de transfert", "encours", 1);
  obj("GEL-2001", "c6", 1, "Tracer un diagramme de Bode", "afaire", null);
  obj("IFT-1004", "c2", 1, "Insérer et retirer dans une liste chaînée", "maitrise", 4);
  obj("IFT-1004", "c3", 1, "Complexité d'un algorithme récursif", "encours", 12);
  obj("IFT-1004", "c3", 2, "Pile d'appels et récursion terminale", "afaire", 12);
  // Plan de cours (§12) : chapitre prévu par séance, exceptions de présence.
  const plan = (id, o) => { const [cours, date, hm] = id.split("__"); seed[`plansCours/${id}`] = { cours, date, debut: `${hm.slice(0, 2)}:${hm.slice(2)}`, chapitre: null, matiere: null, presence: null, ...o }; };
  plan("MAT-1900__2026-11-23__0830", { chapitre: "c5" });
  plan("MAT-1900__2026-11-25__0800", { chapitre: "c6", presence: "oui" });
  plan("MAT-1900__2026-11-30__0830", { chapitre: "c6" });
  plan("MAT-1900__2026-12-02__0800", { matiere: "Ch. 7 — Transformée de Fourier", presence: "oui" });
  plan("MAT-1900__2026-12-07__0830", { matiere: "Ch. 7 — Transformée de Fourier (suite)" });
  plan("MAT-1900__2026-12-09__0800", { matiere: "Ch. 8 — Applications" });
  plan("MAT-1900__2026-12-14__0830", { matiere: "Révision" });
  plan("IFT-1004__2026-11-30__1630", { chapitre: "c3" });
  plan("IFT-1004__2026-12-04__1630", { matiere: "Ch. 4 — Piles et files" });
  plan("GEL-2001__2026-12-01__1530", { chapitre: "c6" });
  // Séances notées : une note par bloc, jamais par objectif.
  seed["seances/e1"] = { cours: "GEL-2001", obj: ["GEL-2001__c5__o1"], statut: "depasse", date: "2026-11-30T16:00:00.000Z", minutes: 120, note: "difficile", commentaire: "Le module en dB m'a pris du temps.", titre: "Ch. 5 Réponse en fréquence" };
  seed["seances/e3"] = { cours: "MAT-1900", obj: ["MAT-1900__c4__o9"], echeance: "MAT-1900__partiel-2", statut: "partiel", date: "2026-12-01T01:00:00.000Z", minutes: 60, note: "correct", commentaire: null, titre: "Ch. 4 Laplace" };
  seed["seances/old1"] = { cours: "MAT-1900", obj: ["MAT-1900__c4__o1", "MAT-1900__c4__o2", "MAT-1900__c5__o1"], statut: "complet", date: "2026-11-13T01:00:00.000Z", minutes: 90, note: "facile", titre: "Révision Laplace" };
  seed["seances/old2"] = { cours: "MAT-1900", obj: ["MAT-1900__c5__o3"], statut: "complet", date: "2026-11-30T01:00:00.000Z", minutes: 60, note: "difficile", titre: "Coefficients de Fourier" };
  // Projets et tâches (§10).
  seed["tags/perso"] = { nom: "Perso" };
  seed["tags/maison"] = { nom: "Maison" };
  seed["projets/tp2"] = { titre: "TP2 — Parseur JSON", cours: "IFT-1004", echeance: "2026-12-06", membres: ["Julie", "Marc"], statut: "actif", ordre: 0 };
  seed["projets/ampli"] = { titre: "Projet — Amplificateur audio", cours: "GEL-2001", echeance: "2026-12-11", membres: ["Sam"], statut: "actif", ordre: 1 };
  seed["projets/demenagement"] = { titre: "Déménagement", tag: "perso", echeance: "2026-12-31", membres: ["Léa"], statut: "actif", ordre: 2 };
  seed["projets/portfolio"] = { titre: "Portfolio web", tag: "perso", membres: [], statut: "actif", ordre: 3 };
  seed["projets/tp1"] = { titre: "TP1 — Calculatrice", cours: "IFT-1004", echeance: "2026-10-20", membres: [], statut: "termine", ordre: 4 };
  const tache = (projet, id, titre, o) => { seed[`taches/${projet}__${id}`] = { projet, titre, responsable: "moi", estimeMin: 60, statut: "afaire", sousTaches: [], dependances: [], ...o }; };
  tache("tp2", "enonce", "Lire l'énoncé et le barème", { estimeMin: 30, horsBlocsMin: 25, statut: "terminee", ordre: 0 });
  tache("tp2", "grammaire", "Grammaire JSON (BNF)", { responsable: "Julie", horsBlocsMin: 90, statut: "terminee", ordre: 1 });
  tache("tp2", "lexer", "Lexer", { estimeMin: 120, statut: "encours", dependances: ["tp2__grammaire"], sousTaches: [{ texte: "Jetons de base", fait: true }, { texte: "Chaînes et échappements", fait: true }, { texte: "Nombres (exposants, négatifs)", fait: false }], ordre: 2 });
  tache("tp2", "cas", "Cas de test fournis", { responsable: "Marc", ordre: 3 });
  tache("tp2", "parseur", "Parseur récursif", { estimeMin: 150, dependances: ["tp2__lexer"], ordre: 4 });
  tache("tp2", "tests", "Tests unitaires", { estimeMin: 90, dependances: ["tp2__cas"], ordre: 5 });
  tache("tp2", "rapport", "Rapport", { responsable: "Julie", dependances: ["tp2__parseur", "tp2__tests"], ordre: 6 });
  tache("ampli", "schema", "Schéma et calculs", { estimeMin: 180, statut: "terminee", horsBlocsMin: 200, ordre: 0 });
  tache("ampli", "montage", "Montage", { estimeMin: 240, dependances: ["ampli__schema"], ordre: 1 });
  tache("ampli", "mesures", "Mesures", { estimeMin: 120, responsable: "Sam", dependances: ["ampli__montage"], ordre: 2 });
  tache("demenagement", "boites", "Boîtes", { estimeMin: 180, ordre: 0 });
  tache("demenagement", "camion", "Réserver le camion", { estimeMin: 30, statut: "terminee", ordre: 1 });
  tache("demenagement", "adresse", "Changement d'adresse", { estimeMin: 45, responsable: "Léa", dependances: ["demenagement__boites"], ordre: 2 });
  tache("portfolio", "maquette", "Maquette", { estimeMin: 120, statut: "terminee", ordre: 0 });
  tache("portfolio", "pages", "Pages", { estimeMin: 300, ordre: 1 });
  tache("tp1", "tout", "Tout le TP", { estimeMin: 300, statut: "terminee", ordre: 0 });
  seed["ecarts/MAT-1900"] = { manuel: 18 };
  // Jauges et plan de la semaine (docs/DESIGN.md §13).
  const phases = (id, debut, ph) => Object.assign(seed[`echeances/${id}`], { debut, phases: ph.map(([nom, part, limite, mode], i) => ({ id: nom.split(" ")[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), nom, part, limite, mode })) });
  phases("MAT-1900__partiel-2", "2026-11-28", [["Comprendre", 50, "2026-12-02", "objectifs"], ["Pratiquer", 40, "2026-12-03", "temps"], ["Réviser les fragiles", 10, "2026-12-04", "temps"]]);
  phases("IFT-1004__tp2", "2026-11-28", [["Concevoir", 15, "2026-11-30", "temps"], ["Réaliser", 65, "2026-12-05", "temps"], ["Vérifier et rendre", 20, "2026-12-06", "temps"]]);
  phases("GEL-2001__rapport-labo-3", "2026-11-28", [["Rédiger", 70, "2026-12-01", "temps"], ["Relire", 30, "2026-12-02", "temps"]]);
  phases("MAT-1900__final", "2026-12-01", [["Comprendre", 60, "2026-12-09", "objectifs"], ["Pratiquer", 30, "2026-12-13", "temps"], ["Réviser", 10, "2026-12-16", "temps"]]);
  phases("GEL-2001__final", "2026-12-01", [["Comprendre", 60, "2026-12-09", "objectifs"], ["Pratiquer", 30, "2026-12-12", "temps"], ["Réviser", 10, "2026-12-14", "temps"]]);
  const el = (id, o) => { seed[`plan/${id}`] = { dureeMin: 60, jour: null, echeance: null, phase: null, obj: [], fait: false, ordre: Object.keys(seed).filter((k) => k.startsWith("plan/")).length, ...o }; };
  const P2 = "MAT-1900__partiel-2", T2 = "IFT-1004__tp2", L3 = "GEL-2001__rapport-labo-3";
  el("a1", { titre: "Concevoir le TP2", dureeMin: 60, jour: "2026-11-30", echeance: T2, phase: "concevoir", cours: "IFT-1004", fait: true });
  el("a2", { titre: "Ch. 4 · Laplace", dureeMin: 90, jour: "2026-11-30", echeance: P2, phase: "comprendre", cours: "MAT-1900", fait: true });
  el("b1", { titre: "Ch. 6 · EDP (2 objectifs)", dureeMin: 90, jour: "2026-12-01", echeance: P2, phase: "comprendre", cours: "MAT-1900" });
  el("b2", { titre: "Série d'exercices du ch. 5", dureeMin: 60, jour: "2026-12-01", echeance: P2, phase: "pratiquer", cours: "MAT-1900" });
  el("b3", { titre: "Lexer du TP2", dureeMin: 120, jour: "2026-12-01", echeance: T2, phase: "realiser", cours: "IFT-1004", tache: "tp2__lexer", projet: "tp2" });
  el("a3", { titre: "Rédiger le rapport labo 3", dureeMin: 120, jour: "2026-11-30", echeance: L3, phase: "rediger", cours: "GEL-2001", fait: true });
  el("b4", { titre: "Relire le rapport labo 3", dureeMin: 30, jour: "2026-12-01", echeance: L3, phase: "relire", cours: "GEL-2001", fait: true });
  el("c1", { titre: "Fin du ch. 6", dureeMin: 90, jour: "2026-12-02", echeance: P2, phase: "comprendre", cours: "MAT-1900" });
  el("c2", { titre: "Pratiquer le ch. 4", dureeMin: 60, jour: "2026-12-02", echeance: P2, phase: "pratiquer", cours: "MAT-1900" });
  el("c3", { titre: "Parseur du TP2", dureeMin: 150, jour: "2026-12-02", echeance: T2, phase: "realiser", cours: "IFT-1004" });
  el("d1", { titre: "Anciens examens", dureeMin: 120, jour: "2026-12-03", echeance: P2, phase: "pratiquer", cours: "MAT-1900" });
  el("d2", { titre: "Exercices du ch. 6", dureeMin: 90, jour: "2026-12-03", echeance: P2, phase: "pratiquer", cours: "MAT-1900" });
  el("e1", { titre: "Revoir les objectifs fragiles", dureeMin: 30, jour: "2026-12-04", echeance: P2, phase: "reviser", cours: "MAT-1900" });
  el("f1", { titre: "Réaliser le TP2", dureeMin: 180, jour: "2026-12-05", echeance: T2, phase: "realiser", cours: "IFT-1004" });
  el("g1", { titre: "Vérifier et rendre", dureeMin: 60, jour: "2026-12-06", echeance: T2, phase: "verifier", cours: "IFT-1004" });
  el("z1", { titre: "Plan du rapport labo 4", dureeMin: 45, cours: "GEL-2001" });
  el("z2", { titre: "Filtrage : choisir les données", dureeMin: 60, cours: "MAT-1900" });
  seed["capacite/2026-12-03"] = { minutes: 180 };
  for (const j of ["2026-11-30", "2026-12-01", "2026-12-02"]) seed[`capacite/${j}`] = { minutes: 300 };
  // Blocs terminés pour l'écart prévu / réel (prévu → réel).
  const hist = (cat, titres) => titres.forEach(([titre, prevu, reel], i) => {
    seed[`seances/h-${cat}-${i}`] = { ...(cat.startsWith("tag:") ? { tag: cat.slice(4) } : { cours: cat }), obj: [], statut: reel > prevu ? "depasse" : "complet", minutes: reel, prevuMin: prevu, note: null, titre,
      date: new Date(Date.parse("2026-11-30T20:00:00-05:00") - i * 2 * 86400000).toISOString() };
  });
  hist("IFT-1004", [["Ch. 3 Récursivité", 90, 120], ["Labo 5 — prépa", 60, 60], ["TP1 — Débogage", 120, 165], ["TP1 — Interface", 90, 105], ["Ch. 2 Listes", 60, 75], ["TP1 — Tests", 60, 70], ["Ch. 1 Bases", 60, 60]]);
  hist("GEL-2001", [["Bode", 60, 60], ["Thévenin", 90, 95], ["Montage", 120, 125], ["Prélab", 60, 63]]);
  hist("tag:perso", [["Boîtes cuisine", 60, 55], ["Portfolio — maquette", 120, 105], ["Tri des livres", 60, 55], ["Pages", 90, 85], ["Ménage", 60, 55]]);
  hist("tag:maison", [["Peinture", 120, 150], ["Étagère", 60, 70]]);
  seed["seances/t-lexer-1"] = { cours: "IFT-1004", obj: [], statut: "depasse", minutes: 75, prevuMin: 60, titre: "Lexer", tache: "tp2__lexer", projet: "tp2", date: "2026-12-01T01:15:00.000Z" };
  for (const [p, d] of Object.entries(seed)) docs.set(p, d);

  /* ---------------- sample (réponses fixes) */
  async function sample() { return { text: "" }; }
  sample.json = async (prompt) => {
    await new Promise((r) => setTimeout(r, 400));
    if (prompt.includes("Tu modifies l'agenda") && /Demande de l.étudiant : « [^»]*objectif/i.test(prompt)) return { message: "J'ajoute la forme complexe au bloc de ce soir.", operations: [{ op: "modifier", id: "e5", ajouterObj: ["MAT-1900/c5/o5"] }] };
    if (prompt.includes("Tu modifies l'agenda")) return { message: "Je déplace le bloc Ch. 6 à jeudi 13 h et j'ajoute une révision de Parseval vendredi soir.", operations: [{ op: "deplacer", id: "e6", debut: "2026-12-03T17:00", fin: "2026-12-03T19:00" }, { op: "ajouter", titre: "Parseval et forme complexe", type: "etude", cours: "MAT-1900", debut: "2026-12-04T19:00", fin: "2026-12-04T20:30", obj: ["MAT-1900/c5/o4", "MAT-1900/c5/o5"], echeance: "MAT-1900/final" }, { op: "retirer", id: "e17" }] };
    if (prompt.includes("début de chaque page")) return { resume: "J'ai trouvé 2 chapitres dans ce PDF : la suite du Ch. 6 (déjà existant) et un nouveau Ch. 7. Change le rattachement d'une section si besoin.", sections: [{ cle: "c6", num: 6, titre: "Équations aux dérivées partielles", pageDebut: 1, pageFin: 1 }, { cle: null, num: 7, titre: "Transformée de Fourier", pageDebut: 1, pageFin: 1 }] };
    if (prompt.includes("Chapitre : Ch. 7") || prompt.includes("Transformée de Fourier\nObjectifs")) return { objectifs: [{ texte: "Définir la transformée de Fourier et son inverse", poids: 1 }, { texte: "Calculer la transformée de fonctions usuelles", poids: 2 }, { texte: "Appliquer le théorème de convolution", poids: 3 }, { texte: "Résoudre une EDO par transformée de Fourier", poids: 3 }, ...Array.from({ length: 12 }, (_, i) => ({ texte: `Objectif supplémentaire numéro ${i + 1} sur la transformée de Fourier, formulé un peu plus longuement`, poids: 1 + (i % 3) }))] };
    return { objectifs: [{ texte: "Séparation des variables pour l'équation de la chaleur", poids: 3 }, { texte: "Conditions aux limites de Dirichlet et de Neumann", poids: 2 }, { texte: "Classer une EDP linéaire d'ordre 2", poids: 1, doublon: true }], sections: [{ cle: "c6", num: 6, titre: "Équations aux dérivées partielles", objectifs: [{ texte: "Conditions aux limites de Dirichlet et de Neumann", poids: 2 }] }] };
  };

  const user = { async me() { return { name: "Tristan" }; }, async isOwner() { return true; } };
  const caps = { mcp, db, sample, user, assets: null };
  window.claude = { use: async (n) => caps[n] ?? null };

  // Horloge figée au mardi 1er décembre 2026, 16 h 10, pour des captures stables.
  const FIXE = Date.parse("2026-12-01T16:10:00-05:00");
  const RealDate = Date;
  const offset = FIXE - RealDate.now();
  window.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); }
    static now() { return RealDate.now() + offset; }
  };
})();
