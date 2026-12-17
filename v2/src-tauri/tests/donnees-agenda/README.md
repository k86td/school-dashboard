# Agenda SchoolDashboard d'exemple

Une réponse de l'API Google Agenda (`events.list`) écrite à la main, pour les tests de
`src/calendar/`. Elle mêle des échéances (examen, remise, avec ou sans les clés `poids`,
`effort` et `chapitres` de la V2) et des événements à ignorer : bloc d'étude, labo à
l'horaire, événement annulé, événement sans balise `[sd]`.
