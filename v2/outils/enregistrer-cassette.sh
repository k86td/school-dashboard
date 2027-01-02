#!/usr/bin/env bash
# Enregistre une cassette : la vraie réponse de `claude -p` pour un document,
# avec la consigne de référence de l'app, sans compiler l'app.
#
#   v2/outils/enregistrer-cassette.sh <document.pdf> [commande claude]
#
# Écrit v2/src-tauri/tests/donnees-organiser/cassettes/<sha256>.json. Le
# document lui-même n'est pas copié dans le dépôt. Claude Code tourne dans un
# dossier temporaire qui ne contient que le document (copié en plan.pdf), avec
# l'outil Read seul, comme dans l'app.
set -euo pipefail

doc="${1:?usage : $0 <document.pdf> [commande claude]}"
claude="${2:-claude}"
ici="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
donnees="$ici/../src-tauri/tests/donnees-organiser"
consigne_f="$donnees/consigne-plan.txt"
[ -f "$doc" ] || { echo "Document introuvable : $doc" >&2; exit 1; }
[ -f "$consigne_f" ] || { echo "Consigne introuvable : $consigne_f" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
cp -- "$doc" "$tmp/plan.pdf"

echo "Analyse de $(basename "$doc") par $claude -p (une à quelques minutes)…" >&2
(cd "$tmp" && "$claude" -p "$(cat "$consigne_f")" \
  --output-format json --allowedTools Read \
  --disallowedTools Bash Edit Write MultiEdit NotebookEdit WebFetch WebSearch Task \
  </dev/null >"$tmp/sortie.json")

version="$("$claude" --version 2>/dev/null | head -1 || true)"
mkdir -p "$donnees/cassettes"
DOC="$doc" CONSIGNE="$consigne_f" SORTIE="$tmp/sortie.json" VERSION="$version" \
  DOSSIER="$donnees/cassettes" node -e '
const fs = require("fs"), crypto = require("crypto"), path = require("path");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const e = process.env;
const c = {
  version: 1,
  document_sha256: sha(fs.readFileSync(e.DOC)),
  document: path.basename(e.DOC),
  consigne_sha256: sha(fs.readFileSync(e.CONSIGNE)),
  source: ("claude -p " + e.VERSION).trim(),
  enregistree: new Date().toISOString().slice(0, 10),
  sortie: fs.readFileSync(e.SORTIE, "utf8"),
};
const f = path.join(e.DOSSIER, c.document_sha256 + ".json");
fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");
const s = JSON.parse(c.sortie);
console.log(f);
console.log(s.is_error ? "ERREUR : " + s.result : "OK : " + String(s.result).slice(0, 300));
'
