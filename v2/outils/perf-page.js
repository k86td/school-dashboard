// Le scénario de mesure, joué dans la vraie page (feature `perf`). Durées en ms.
(() => {
  // Toujours le même jour (lundi 22 février 2027, 9 h), donc le même plan. `Date.now()` reste vrai.
  const ecart = new Date(2027, 1, 22, 9) - Date.now();
  window.Date = new Proxy(Date, { construct: (D, a) => new D(...(a.length ? a : [D.now() + ecart])) });
  const mesures = {};
  const noter = (geste, mesure, v) => ((mesures[geste] ??= {})[mesure] ??= []).push(v);
  const q = (s) => document.querySelector(s);
  const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const image = () => new Promise(requestAnimationFrame);
  // Depuis le geste : l'heure du premier et du dernier changement (mis en page), les éléments recréés.
  let [premier, dernier, elements] = [0, 0, 0];
  new MutationObserver((liste) => {
    for (const m of liste) for (const n of m.addedNodes) elements += 1 + (n.getElementsByTagName?.("*").length ?? 0);
    document.body?.offsetHeight;
    dernier = performance.now();
    premier ||= dernier;
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const debuter = () => ([premier, elements] = [0, 0]) && performance.now();
  // Rien n'a bougé depuis 150 ms.
  async function calme() {
    do await pause(50);
    while (performance.now() - dernier < 150);
  }

  // Suit 24 images : combien par seconde, et combien en retard (plus de 25 ms).
  async function suivre(geste, bouger, image0) {
    const images = [image0 ?? (await image())];
    for (let i = 1; i <= 24; i++) {
      bouger?.(i / 24);
      images.push(await image());
    }
    noter(geste, "images", 24_000 / (images[24] - images[0]));
    noter(geste, "retard", images.filter((t, i) => i && t - images[i - 1] > 25).length / 0.24);
  }

  async function mesurer(geste, faire) {
    await calme();
    const image0 = await image();
    const debut = debuter();
    faire();
    await suivre(geste, null, image0);
    await calme();
    if (!premier) throw Error(`${geste} : rien n'a bougé`);
    noter(geste, "reaction", premier - debut);
    noter(geste, "a_jour", dernier - debut);
    noter(geste, "elements", elements);
  }
  const cliquer = (geste, bouton) => mesurer(geste, () => bouton.click());

  // Tirer une poignée : pas à pas, puis sans attendre, puis la lâcher.
  async function tirer(geste, poignee, deCote = false) {
    await calme();
    const { x, y, width, height } = poignee.getBoundingClientRect();
    const souris = (type, u) => {
      const [dx, dy] = deCote ? [40 * Math.abs(Math.sin(8 * u * Math.PI)), 0] : [0, 8 + 30 * Math.sin(u * Math.PI)];
      const ou = { clientX: x + width / 2 + dx, clientY: y + height / 2 + dy };
      poignee.dispatchEvent(new PointerEvent(type, { bubbles: deCote, pointerId: 1, pointerType: "mouse", ...ou }));
    };
    souris("pointerdown", 0);
    for (let i = 1; i <= 15; i++) {
      const debut = debuter();
      souris("pointermove", i / 16);
      while (!premier) await image();
      noter(geste, "reaction", premier - debut);
      noter(geste, "elements", elements);
    }
    await suivre(geste, (u) => souris("pointermove", u));
    await mesurer(`${geste}, lâcher`, () => souris("pointerup", 1));
  }

  // Un appel à Rust : l'aller-retour (moyenne de 20) et la taille de la réponse.
  async function appeler(geste, commande, args) {
    const debut = performance.now();
    for (let i = 0; i < 20; i++) await window.__TAURI__.core.invoke(commande, args);
    noter(geste, "a_jour", (performance.now() - debut) / 20);
    noter(geste, "ko", JSON.stringify(await window.__TAURI__.core.invoke(commande, args)).length / 1024);
  }

  async function scenario() {
    while (!q("#page-aujourdhui h2")) await image();
    noter("Ouvrir l'app", "a_jour", Date.now()); // perf.mjs en retire l'heure du lancement.
    const page = (nom) => q(`#onglets [data-page=${nom}]`);
    for (let tour = 0; tour < 3; tour++) {
      await cliquer("Aller à Session", page("session"));
      await cliquer("Ouvrir une fiche", q("#plan .nom"));
      q("#dx").click();
      await cliquer("Aller à Organiser", page("organiser"));
      await cliquer("Aller à Réglages", page("reglages"));
      await cliquer("Aller à Aujourd'hui", page("aujourdhui"));
    }
    for (let tour = 0; tour < 3; tour++) {
      await cliquer("Toucher +", q("[data-a=plus]"));
      await cliquer("Toucher −", q("[data-a=moins]"));
      await cliquer("Toucher « C'est fait »", q("[data-fait]"));
      await cliquer("Toucher « Annuler »", q("#snk button"));
    }
    await pause(7000); // Le message du bas et les pointillés s'effacent tout seuls.
    page("session").click();
    for (let tour = 0; tour < 2; tour++) {
      await tirer("Tirer la vague", q("#poi"));
      await tirer("Tirer une journée", q("#pj"));
    }
    for (let tour = 0; tour < 3; tour++) {
      await cliquer("Ajouter des heures : ouvrir", q("#plu"));
      q("[data-mot=quoi]").click();
      await cliquer("Ajouter des heures : changer un mot", q("#a-choix [aria-pressed=false]"));
      await cliquer("Ajouter des heures : annuler", q("#a-annuler"));
    }
    q("#tp").click();
    for (let tour = 0; tour < 3; tour++) {
      await cliquer("Révisions courtes : ouvrir", q("#rt0"));
      q("#r-phrase [data-m=h]").click();
      await cliquer("Révisions courtes : changer la durée", q("#r-choix [aria-pressed=false]"));
      await tirer("Révisions courtes : tirer un point", [...document.querySelectorAll(".lg:last-child i")].at(1), true);
      await cliquer("Révisions courtes : annuler", q("#r-annuler"));
    }
    await pause(7000);
    for (let tour = 0; tour < 3; tour++) await suivre("Défiler Session", (u) => scrollTo(0, 1000 * u));
    await appeler("Rust : calculer un aperçu", "essayer_action", { action: { type: "semaine", d: 20871, h: 30 } });
    await appeler("Rust : tout relire", "session", { aujourdhui: dateDuJour() });
  }

  const rendre = () => window.__TAURI__.core.invoke("perf_rapport", { mesures });
  addEventListener("load", () => scenario().then(rendre, (e) => rendre((mesures.erreur = String(e)))));
})();
