`maquette.json` : le calcul de la maquette « Vagues de la session » (validée le 22 décembre
2026), avec ses données fictives. Pour huit situations (départ, semaine tirée, journée tirée,
heures en plus, bloc réglé, effort…), le plan de départ et ce que la maquette donnait : heures
par semaine, blocs de chaque journée, révisions courtes. Le test `comme_la_maquette` vérifie
que le calcul en Rust donne la même chose.

Une seule différence avec la maquette : la date où chaque travail commence. Elle y était écrite
à la main ; ici elle suit la règle de l'app (`debut_du_travail`), dans les deux calculs.
