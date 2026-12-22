// Thème : « auto » suit le système, « clair » et « sombre » le forcent.
// Gardé dans le navigateur de l'app (localStorage), rien côté Rust.
(function () {
  const choix = localStorage.getItem("theme") || "auto";
  if (choix !== "auto") document.documentElement.dataset.theme = choix;
})();
