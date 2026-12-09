# school-dashboard

Dashboard d'études publié comme artifact Claude : jauges par échéance, plan de la semaine, calendrier branché à l'agenda Google
« SchoolDashboard », cours et objectifs, échéances, ajout de connaissances (PDF ou texte).
Conception : [docs/DESIGN.md](docs/DESIGN.md).

## Structure

- `src/` : la page publiée telle quelle (`index.html`, `style.css`, `app/**`), sans build.
- `tests/` : tests Node de la balise `[sd]`, des calculs et des dates.
- `dev/` : aperçu local avec des données d'exemple qui simulent `window.claude`.

## Développer

```sh
npm test                       # tests (fuseau America/Toronto)
python3 -m http.server 8765    # puis http://localhost:8765/dev/
```

## Publier

Après un merge dans `main`, publier `src/index.html` comme nouvelle version du même artifact,
avec `style.css` et chaque fichier de `src/app/` (y compris `app/views/`) dans `files`, et les capacités :

```json
{
  "mcp": { "servers": [{ "server": "Google Calendar", "tools": ["list_calendars", "list_events", "update_event", "create_event", "delete_event"] }] },
  "db": {},
  "user": { "scopes": ["profile"] },
  "sample": {},
  "assets": {}
}
```
