// CENTRAL DE AJUDA EM FRANCES (07/12/2026, DeCS F5b - frances como idioma
// completo do site). Os mesmos topicos de conteudo.ts (mesmo id), traduzidos.
// Ao mudar um topico em conteudo.ts, atualize aqui tambem; se faltar um
// topico aqui, a ajuda em frances mostra o texto em portugues.
// Os comandos de voz ficam em portugues: e o idioma que a voz entende.
import type { TextoAjuda } from './conteudo'

export const AJUDA_FR: Record<string, TextoAjuda> = {
  "navegar": {
    "titulo": "Comment naviguer dans Rádix",
    "resumo": "Le menu de gauche mène à tous les écrans que votre profil peut utiliser.",
    "passos": [
      "Utilisez le menu « Navigation », à gauche, pour changer d’écran. Sur certains écrans (Mes images, Partagées avec moi, Suggestions), le menu est réduit, avec seulement les icônes : cliquez sur « Ouvrir le menu de navigation » pour voir les noms.",
      "Chaque profil ne voit que les écrans qu’il peut utiliser (l’étudiant voit, par exemple, Banque d’images, Mes images et Partagées avec moi).",
      "En haut de chaque écran, « Retour » ramène à l’écran précédent (avec les filtres utilisés) et « Accueil » mène directement à votre écran d’accueil.",
      "Le nombre à côté de « Partagées avec moi » indique combien de nouvelles images vous sont arrivées.",
      "Pour sortir en toute sécurité, cliquez sur « Se déconnecter », en bas du menu."
    ],
    "palavras": "menu navigation ecran écran accueil commencer ou est ecrans barre laterale latérale retour precedent précédent reduit réduit icones icônes"
  },
  "finalidade": {
    "titulo": "À quoi sert Rádix Imago",
    "resumo": "Plateforme académique d’enseignement et de recherche avec des radiographies dentaires anonymisées.",
    "passos": [
      "Les images servent à l’étude et à la recherche. Elles ne sont pas utilisées pour le diagnostic ni pour les comptes rendus de patients.",
      "Toutes les images sont anonymisées : aucune donnée permettant d’identifier le patient ne reste disponible (LGPD, loi brésilienne sur la protection des données).",
      "Chaque image passe par la curation : un curateur vérifie l’anonymisation et décrit ce que montre l’image.",
      "Seules les images approuvées en curation apparaissent dans la Banque d’images et dans la Recherche avancée."
    ],
    "palavras": "a propos qu est ce que objectif lgpd anonymisee anonymisée anonymisation confidentialite confidentialité diagnostic compte rendu enseignement recherche"
  },
  "tema": {
    "titulo": "Passer au thème clair ou sombre",
    "resumo": "Par défaut, Rádix suit le thème de votre ordinateur ; le bouton lune/soleil le change manuellement.",
    "passos": [
      "Avec un petit « A » sur le bouton lune/soleil (en haut de l’écran), le thème est automatique : il suit le réglage d’apparence de votre ordinateur ou téléphone.",
      "Cliquez sur le bouton pour choisir le thème opposé. Cliquez de nouveau pour l’autre thème, et encore une fois pour revenir à l’automatique.",
      "Passez la souris sur le bouton pour voir quel thème est actif.",
      "Le choix est enregistré dans ce navigateur."
    ],
    "dica": "Dans une salle peu éclairée, le thème sombre fatigue moins ; dans un lieu bien éclairé, le clair est souvent plus facile à lire. Faites des pauses : toutes les 20 minutes, regardez au loin pendant 20 secondes.",
    "palavras": "theme thème clair sombre mode nuit automatique systeme système couleur fond blanc noir soleil lune apparence affichage fatigue yeux"
  },
  "fotoPerfil": {
    "titulo": "Changer ou retirer la photo de profil",
    "resumo": "Depuis votre nom, en haut à droite, dans « Mon profil ».",
    "passos": [
      "Cliquez sur votre nom, en haut à droite.",
      "Choisissez « Mon profil ».",
      "Cliquez pour choisir une photo (JPEG, PNG ou WEBP, jusqu’à 5 Mo), puis sur « Enregistrer la photo ».",
      "Pour retirer la photo actuelle, utilisez « Retirer la photo actuelle »."
    ],
    "palavras": "photo profil avatar image de l utilisateur changer photo mon profil portrait"
  },
  "sair": {
    "titulo": "Se déconnecter du système",
    "resumo": "Utilisez « Se déconnecter » dans le menu de gauche ou dans le menu de votre nom.",
    "passos": [
      "Cliquez sur « Se déconnecter », en bas du menu de gauche (ou cliquez sur votre nom, en haut, puis sur « Se déconnecter »).",
      "Sur les ordinateurs partagés (laboratoire, clinique), déconnectez-vous toujours à la fin."
    ],
    "palavras": "sortir se deconnecter déconnecter fermer session logout quitter terminer"
  },
  "senha": {
    "titulo": "J’ai oublié mon mot de passe",
    "resumo": "Sur l’écran de connexion, utilisez « Mot de passe oublié ».",
    "passos": [
      "Sur l’écran de connexion, cliquez sur « Mot de passe oublié ».",
      "Tapez l’e-mail de votre compte et cliquez sur « Envoyer les instructions ».",
      "Ouvrez l’e-mail reçu et suivez le lien pour créer un nouveau mot de passe (8 caractères minimum).",
      "Rien reçu ? Vérifiez le dossier des spams."
    ],
    "palavras": "mot de passe oublie oublié reinitialiser réinitialiser changer recuperer récupérer acces accès password"
  },
  "solicitarAcesso": {
    "titulo": "Comment une nouvelle personne demande un accès",
    "resumo": "Avec le formulaire « Demander un accès », sur l’écran de connexion.",
    "passos": [
      "Sur l’écran de connexion, cliquez sur « Demander un accès ».",
      "Remplissez le nom, l’e-mail, le mot de passe et le type d’accès souhaité.",
      "Confirmez l’e-mail avec le lien reçu (valable 24 heures).",
      "Ensuite, un administrateur examine la demande et active le profil."
    ],
    "palavras": "inscription s inscrire creer créer compte nouvel utilisateur demander acces accès enregistrement"
  },
  "bancoImagens": {
    "titulo": "Utiliser la Banque d’images",
    "resumo": "Affiche les images approuvées par type d’examen et, à côté des Tomodensitométries, par observation et qualité.",
    "passos": [
      "Dans le menu, cliquez sur « Banque d’images ».",
      "Cliquez sur la carte du type d’examen (Rétro-alvéolaires, Panoramiques, Rétro-coronaires, Occlusales ou Tomodensitométries) : les miniatures de ce type s’ouvrent directement.",
      "À côté des Tomodensitométries, le cadre « Observations et qualité » liste Anatomie normale, Caries, Lésions périapicales, Perte osseuse, Dents incluses, Traitement endodontique, Erreurs techniques et Images de haute qualité didactique, chacun avec une courte description et le nombre. Cliquez sur l’un d’eux pour voir les images.",
      "Pour filtrer davantage (dent, observation, erreur technique...), utilisez le bouton « Recherche avancée »."
    ],
    "palavras": "banque d images collection categories catégories type d examen retro alveolaire rétro-alvéolaire periapicale périapicale panoramique retro coronaire bitewing occlusale tomodensitometrie tomodensitométrie scanner voir images observations et qualite qualité anatomie normale carie perte osseuse erreurs techniques haute qualite"
  },
  "buscaAvancada": {
    "titulo": "Comment utiliser la recherche avancée",
    "resumo": "Combinez des filtres (dents, type d’examen, observation, erreur technique...) pour trouver des images.",
    "passos": [
      "Ouvrez-la avec le bouton « Recherche avancée » de la Banque d’images.",
      "Choisissez les filtres voulus : type d’examen, dents, observation, région, erreur technique, qualité, sexe, âge...",
      "Pour chercher par texte, écrivez dans « Chercher par mots » (accepte sans accent, le pluriel et les synonymes ; les termes de la collection sont en portugais).",
      "Cliquez sur « Chercher ». Les images trouvées apparaissent en cartes juste en dessous.",
      "Pour recommencer, cliquez sur « Effacer les filtres »."
    ],
    "dica": "Pour trouver une image précise, tapez dans « Chercher par mots » son numéro (ex. : 125), l’ID ou l’identifiant qui commence par RADIX- (le même que celui affiché dans le visualiseur, avec le bouton « Copier »). Au clavier : Tab passe d’un filtre à l’autre et les flèches ← → parcourent les options.",
    "palavras": "recherche avancee avancée chercher filtrer filtres trouver images observation pathologie lesion lésion carie mot texte comment chercher numero numéro de l image id identifiant radix code n°"
  },
  "buscaDentes": {
    "titulo": "Chercher par dent ou groupe de dents",
    "resumo": "Cliquez sur les dents de l’odontogramme ou sur un groupe (incisives, molaires...).",
    "passos": [
      "Dans la recherche avancée, allez à « Dents ou groupes de dents (FDI) ».",
      "Cliquez sur un groupe (Incisives, Canines, Prémolaires, Molaires, Troisièmes molaires) pour cocher toutes ses dents en une fois. Cliquez de nouveau pour décocher.",
      "Ou cliquez sur chaque dent de l’odontogramme (notation FDI, ex. : 36 = première molaire inférieure gauche).",
      "Pour tout décocher, cliquez sur « Effacer les dents »."
    ],
    "palavras": "dent dents groupe odontogramme fdi numero numéro molaire molaires incisive canine premolaire prémolaire troisieme troisième dent de sagesse arcade quadrant"
  },
  "buscaTipoErro": {
    "titulo": "Filtrer par type d’examen et erreur technique",
    "resumo": "Quand vous choisissez le type d’examen, la liste des erreurs techniques ne montre que celles possibles pour cet examen.",
    "passos": [
      "Dans la recherche avancée, choisissez le « Type d’examen » (ou utilisez l’icône d’accès rapide, au bout de la ligne du titre).",
      "La case « Erreur technique » ne montre plus que les erreurs qui surviennent dans ce type d’examen.",
      "Choisissez l’erreur et cliquez sur « Chercher »."
    ],
    "palavras": "erreur technique erreurs type d examen acces accès rapide retro alveolaire rétro-alvéolaire periapicale panoramique coupure de cone cône exposition positionnement"
  },
  "resultados": {
    "titulo": "Sélectionner des résultats et les voir à la suite",
    "resumo": "Cochez les images et ouvrez-les toutes ensemble.",
    "passos": [
      "Dans les résultats, cochez la case dans le coin de chaque image (ou utilisez « Tout sélectionner »).",
      "Cliquez sur « Voir N sélectionnées » : les images s’ouvrent à gauche, avec les données de la curation à droite et les marquages du curateur déjà activés. Les flèches ← → passent à la suivante.",
      "« Travailler sur l’image » ouvre le visualiseur complet, avec tous les outils.",
      "Avec des images cochées, « Partager » envoie les images à des collègues ou à un groupe.",
      "Pour décocher, utilisez « Effacer la sélection »."
    ],
    "palavras": "resultats résultats selectionner sélectionner cocher plusieurs toutes suite ouvrir images carte information i description envoyer a des personnes groupes panneau curation a cote à côté marquages actives activés travailler sur l image"
  },
  "salvarMinhas": {
    "titulo": "Enregistrer des images dans Mes images",
    "resumo": "Gardez des images de la recherche dans votre liste personnelle pour les étudier plus tard.",
    "passos": [
      "Dans les résultats de la recherche, sélectionnez les images et utilisez « Enregistrer dans Mes images ».",
      "Ou, dans le visualiseur, cliquez sur « ★ Mes images ».",
      "Les images déjà dans votre liste ne sont pas dupliquées.",
      "Ensuite, ouvrez le menu « Mes images » pour les retrouver."
    ],
    "palavras": "enregistrer garder sauvegarder favori favoris mes images liste personnelle etoile étoile ajouter"
  },
  "minhasImagens": {
    "titulo": "Utiliser l’écran Mes images",
    "resumo": "Votre liste personnelle d’images enregistrées, avec description, agrandissement et retrait.",
    "passos": [
      "Dans le menu, cliquez sur « Mes images ».",
      "Cliquez sur le « i » d’une carte pour ouvrir la description de l’image à côté. La fenêtre se déplace par la barre du haut et se ferme d’un clic.",
      "Cliquez sur l’icône d’agrandissement (flèches) pour voir l’image en grand dans la moitié gauche de l’écran et la description dans la moitié droite.",
      "Cochez plusieurs images et utilisez « Voir les sélectionnées » pour les parcourir."
    ],
    "palavras": "mes images enregistrees enregistrées liste personnelle agrandir plein ecran écran information i description"
  },
  "removerMinhas": {
    "titulo": "Supprimer (retirer) une image de Mes images",
    "resumo": "Cliquez sur le « x » rouge de la carte de l’image.",
    "passos": [
      "Ouvrez « Mes images » dans le menu.",
      "Sur la carte de l’image, cliquez sur le « x » rouge (coin inférieur droit).",
      "L’image sort seulement de VOTRE liste. Elle reste dans la Banque d’images et peut être enregistrée de nouveau quand vous voulez."
    ],
    "dica": "Vos annotations sur l’image ne sont pas supprimées avec elle : si vous enregistrez l’image de nouveau, elles sont toujours là.",
    "palavras": "supprimer retirer enlever effacer image mes images x liste"
  },
  "emailImagens": {
    "titulo": "Envoyer des images par e-mail",
    "resumo": "Depuis le visualiseur (une image) ou depuis Mes images (plusieurs sélectionnées).",
    "passos": [
      "Une image : dans le visualiseur, cliquez sur « ✉ Envoyer par e-mail ». Elle part à l’e-mail de votre compte.",
      "Plusieurs : dans Mes images, cochez les images et cliquez sur « ✉ E-mail (N) ».",
      "Les tomodensitométries (plusieurs coupes) ne partent pas par e-mail : utilisez les boutons de téléchargement (ZIP) dans le visualiseur."
    ],
    "palavras": "courriel email e-mail mail envoyer message images"
  },
  "visualizador": {
    "titulo": "Utiliser le visualiseur d’images",
    "resumo": "Ouvre l’image en grand, avec zoom, contraste et passage d’une image à l’autre.",
    "passos": [
      "Ouvrez une image depuis les résultats de la recherche, depuis Mes images ou depuis Partagées avec moi.",
      "Utilisez la molette de la souris et les outils en haut du visualiseur pour le zoom, le contraste, la rotation et les mesures.",
      "Les flèches ← → du clavier passent à l’image précédente/suivante.",
      "Échap ferme le visualiseur. Le bouton « Plein écran » occupe tout l’écran."
    ],
    "dica": "Le « N° de l’image » et l’identifiant RADIX-… sont affichés en entier, chacun avec le bouton « Copier » - utile pour retrouver la même image plus tard dans la recherche. Les tomodensitométries ont plusieurs coupes : utilisez la molette de la souris ou Page préc. / Page suiv. (voir aussi le sujet « Tomodensitométrie : plans, épaisseur et fenêtres »).",
    "palavras": "visualiseur voir image ouvrir agrandir zoom contraste pivoter mesurer ohif plein ecran écran fleches flèches clavier suivante precedente précédente tomodensitometrie coupes copier numero numéro identifiant radix id"
  },
  "layoutVisualizador": {
    "titulo": "Voir plusieurs images côte à côte",
    "resumo": "Choisissez la disposition de l’écran (combien d’images en même temps).",
    "passos": [
      "Dans le visualiseur, ouvrez le bouton de disposition de l’écran.",
      "Choisissez une disposition prête ou, dans « Personnaliser », passez la souris sur la grille et cliquez sur lignes × colonnes.",
      "Chaque cadre affiche une des images sélectionnées."
    ],
    "palavras": "disposition cote à côte plusieurs images grille comparer deux quatre cadres mosaique mosaïque"
  },
  "tomografia": {
    "titulo": "Tomodensitométrie : plans, épaisseur et fenêtres",
    "resumo": "Axial, Sagittal, Coronal et 3D côte à côte ; on peut agrandir un plan, épaissir la coupe et ajuster les fenêtres.",
    "passos": [
      "Ouvrez la tomodensitométrie dans la Station de travail : les plans Axial, Sagittal, Coronal et 3D apparaissent ensemble.",
      "Pour voir un plan en grand, double-cliquez dessus. Un autre double clic revient aux quatre.",
      "Dans « Épaisseur de coupe », choisissez les millimètres et le mode (MIP, Moyenne ou MinIP) pour additionner des coupes voisines.",
      "Les fenêtres « Os », « Tissus mous », « Dents » et « Implant » changent le contraste ; le bouton droit de la souris ajuste aussi la luminosité et le contraste."
    ],
    "dica": "Les mesures en millimètres viennent de l’examen lui-même (DICOM). Usage éducatif : elles ne sont pas validées pour la planification clinique.",
    "palavras": "tomodensitometrie tomodensitométrie scanner tdm cbct cone beam axial sagittal coronal 3d agrandir plan double clic epaisseur épaisseur mip minip moyenne coupe epaisse fenetre fenêtre os tissus mous dents implant contraste luminosite luminosité ajuster"
  },
  "marcacoesCurador": {
    "titulo": "Voir les marquages et la description du curateur",
    "resumo": "Le « i » affiche la description ; la touche K active et désactive les marquages sur l’image.",
    "passos": [
      "Dans le visualiseur, cliquez sur le badge « i » dans le coin de l’image pour ouvrir la description de la curation (type, dents, observation, altérations, description...).",
      "Le nombre à côté du « i » est le nombre de marquages faits par le curateur.",
      "Appuyez sur K (ou utilisez le bouton de marquage) pour afficher ou masquer les marquages sur l’image.",
      "Dans la description, passez la souris sur « Marquage N » pour le mettre en évidence ; cliquez pour ne voir que celui-ci.",
      "Le « ? » à côté d’un marquage explique l’observation : définition, principaux signes radiographiques et une illustration ; quand il existe du matériel sur la dent marquée, il montre aussi son anatomie. Les illustrations sont didactiques, ce ne sont pas des examens réels."
    ],
    "palavras": "marquage marquages curateur lesion lésion marquee marquée description information i touche k afficher masquer observation point d interrogation ? explication definition définition anatomie dent illustration signes radiographiques"
  },
  "baixar": {
    "titulo": "Télécharger des images",
    "resumo": "Depuis le visualiseur ou depuis le menu « Enregistrer sous » des résultats.",
    "passos": [
      "Une image : dans le visualiseur, cliquez sur « ⬇ Télécharger ».",
      "Tomodensitométries : utilisez « ⬇ Télécharger les images (ZIP) » ou « ⬇ Télécharger le DICOM (ZIP) ».",
      "Plusieurs : dans les résultats de la recherche, sélectionnez les images, utilisez « Enregistrer sous » et choisissez ZIP ou PDF, avec ou sans la description de la curation."
    ],
    "dica": "Le matériel est réservé à l’enseignement et à la recherche : ne le partagez pas hors du contexte académique.",
    "palavras": "telecharger télécharger enregistrer sauvegarder fichier zip pdf dicom exporter ordinateur"
  },
  "imprimir": {
    "titulo": "Imprimer des images ou enregistrer en PDF",
    "resumo": "Dans « Enregistrer sous » : avec la description ou seulement les images.",
    "passos": [
      "Dans les résultats de la recherche (ou dans le visualiseur), ouvrez « Enregistrer sous » puis « Imprimer ».",
      "Choisissez « Toutes celles trouvées » ou « Seulement les sélectionnées », avec ou sans la description de la curation.",
      "Dans la fenêtre qui s’ouvre, choisissez l’imprimante. Pour un PDF, dans « Destination », choisissez « Enregistrer au format PDF ».",
      "Toutes les pages portent l’avis d’usage académique."
    ],
    "dica": "L’impression contient la description de la curation, pas vos annotations personnelles.",
    "palavras": "imprimer impression imprimante papier pdf feuille page"
  },
  "fazerAnotacao": {
    "titulo": "Faire des annotations sur une image",
    "resumo": "Dans la fenêtre d’informations (le « i »), dans « Mes annotations », cliquez sur le crayon.",
    "passos": [
      "Ouvrez la fenêtre d’informations de l’image en cliquant sur le « i ».",
      "Dans « Mes annotations », cliquez sur l’icône du crayon.",
      "Écrivez l’annotation et cliquez sur « Enregistrer » (ou Ctrl+Entrée).",
      "Pour modifier une annotation, cliquez sur son texte."
    ],
    "dica": "Vos annotations sont privées : vous seul les voyez, sauf si vous partagez l’image avec quelqu’un.",
    "palavras": "annotation annotations note notes annoter ecrire écrire commentaire remarque crayon etude étude mes annotations"
  },
  "apagarAnotacao": {
    "titulo": "Supprimer des annotations",
    "resumo": "Cliquez sur la corbeille à côté de l’annotation, puis de nouveau pour confirmer.",
    "passos": [
      "Ouvrez la fenêtre d’informations de l’image (le « i »).",
      "Dans « Mes annotations », cliquez sur la corbeille à côté de l’annotation.",
      "Le bouton devient rouge avec « Supprimer ? » : cliquez de nouveau pour confirmer.",
      "Pour toutes les supprimer en une fois, utilisez « Tout supprimer » (cela demande aussi le second clic).",
      "Avec une annotation ouverte en modification, le bouton « Supprimer » apparaît aussi à côté d’Annuler et d’Enregistrer."
    ],
    "dica": "Pratique pour les notes provisoires : supprimez ce que vous ne voulez plus garder.",
    "palavras": "supprimer annotation annotations effacer retirer enlever note corbeille nettoyer tout supprimer"
  },
  "anotacaoNaImagem": {
    "titulo": "Faire des annotations personnelles sur l’image",
    "resumo": "Dans le visualiseur, vos annotations restent dans « Mes annotations », dans le panneau d’informations de l’image.",
    "passos": [
      "Dans le visualiseur, ouvrez le panneau d’informations de l’image (le « i » sur l’image).",
      "Dans « Mes annotations », cliquez sur « Faire une annotation », écrivez le texte et cliquez sur « Enregistrer ».",
      "Pour modifier, cliquez sur l’annotation ; pour supprimer, utilisez « Supprimer ».",
      "Vous seul voyez vos annotations."
    ],
    "palavras": "annotation sur l image point fleche flèche dessiner marquer endroit couleur texte toujours visible epingle épingle"
  },
  "compartilhar": {
    "titulo": "Partager une image avec une autre personne",
    "resumo": "Dans la fenêtre d’informations (le « i »), utilisez « Partager » ; pour plusieurs images, « Partager » dans les résultats.",
    "passos": [
      "Ouvrez la fenêtre d’informations de l’image dans le visualiseur (le « i »).",
      "Dans la barre d’actions de la fenêtre, cliquez sur « Partager », tapez l’e-mail d’inscription de la personne et, si vous voulez, un message.",
      "La personne voit l’image et vos annotations (lecture seule) dans « Partagées avec moi ».",
      "Pour envoyer plusieurs images en une fois, cochez-les dans les résultats et utilisez « Partager » (personnes ou groupes).",
      "Pour annuler, rouvrez « Partager » et cliquez sur « annuler » à côté du nom."
    ],
    "dica": "Si la personne n’est pas encore inscrite, utilisez « Inviter quelqu’un » : le lien mène seulement à l’inscription ; après l’approbation, partagez de nouveau.",
    "palavras": "partager envoyer a un collegue collègue enseignant eleve élève montrer image annotations annuler plusieurs images personnes groupes inviter barre d actions"
  },
  "compartilhadasComigo": {
    "titulo": "Voir et retirer les images partagées avec moi",
    "resumo": "« Partagées avec moi » a deux onglets : Images et Planches.",
    "passos": [
      "Dans le menu, cliquez sur « Partagées avec moi » (le nombre indique combien sont nouvelles).",
      "Dans l’onglet « Images » : le « i » de la carte ouvre à côté la description de l’image et les annotations de la personne qui l’a envoyée ; l’icône d’agrandissement affiche l’image en grand à gauche et la description à droite.",
      "Pour retirer une image de votre liste, cliquez sur le « x » rouge.",
      "Dans l’onglet « Planches » se trouvent les planches que d’autres personnes vous ont envoyées : ouvrez-les en PDF ou PNG. Le lien reçu par e-mail ouvre directement cet onglet."
    ],
    "palavras": "partagees partagées avec moi recues reçues on m a envoye envoyé pour moi retirer supprimer ouvrir agrandir annotations collegue collègue planches recues onglet planche pdf png"
  },
  "apagarAnotacaoRecebida": {
    "titulo": "Supprimer les annotations de la personne qui a partagé avec moi",
    "resumo": "Elle disparaît seulement de votre vue (ex. : pour imprimer sans elles) ; son auteur garde l’annotation.",
    "passos": [
      "Dans « Partagées avec moi », cliquez sur le « i » de la carte de l’image.",
      "Dans « Annotations de <nom> », cliquez sur la corbeille à côté de l’annotation, puis de nouveau sur « Supprimer ? » pour confirmer.",
      "Pour toutes les retirer en une fois, utilisez « Tout supprimer » (cela demande aussi le second clic).",
      "Vous avez changé d’avis ? Cliquez sur « Afficher les supprimées » pour toutes les revoir."
    ],
    "dica": "Vous ne supprimez jamais l’annotation d’une autre personne : elle cesse seulement de s’afficher pour vous. Les nouvelles annotations de la personne qui a partagé continuent d’apparaître.",
    "palavras": "supprimer effacer retirer cacher masquer annotation annotations recue reçue partagee partagée collegue collègue enseignant expediteur expéditeur imprimer corbeille"
  },
  "responderCompartilhamento": {
    "titulo": "Répondre à la personne qui a partagé une image avec moi",
    "resumo": "Bouton flèche sur la carte (ou « Répondre à… » dans la fenêtre du « i »), sans taper d’e-mail.",
    "passos": [
      "Dans « Partagées avec moi », cliquez sur le bouton flèche (↩) de la carte, ou ouvrez le « i » et utilisez « Répondre à <nom> ».",
      "Écrivez la réponse et cliquez sur « Envoyer » (ou Ctrl+Entrée).",
      "L’image retourne à la personne qui l’a envoyée, avec votre réponse comme message et vos annotations.",
      "La personne la reçoit dans « Partagées avec moi », marquée comme nouvelle, et peut répondre à son tour."
    ],
    "palavras": "repondre répondre reponse réponse renvoyer message discuter enseignant collegue collègue qui a envoye envoyé expediteur expéditeur e-mail"
  },
  "curadoria": {
    "titulo": "Faire la curation d’une image",
    "resumo": "Image dans la moitié gauche, fiche de curation à droite ; le projecteur montre l’élément en cours.",
    "passos": [
      "Dans le menu, cliquez sur « Curation » et choisissez la modalité (Rétro-alvéolaire, Rétro-coronaire, Occlusale, Panoramique, Tomodensitométrie ou Toutes). Les cinq apparaissent toujours, avec le nombre de chacune dans la file.",
      "L’image est dans la moitié gauche et la fiche à droite. Le projecteur éclaire un élément à la fois, en commençant par « Anonymisation validée ».",
      "Remplissez l’élément (type, dents, observation, altérations, erreur technique, description...). ↑ ↓ ou Tab passent d’un élément à l’autre.",
      "En bas de la fiche se trouvent « Enregistrer », « Approuver » et « Demander un second avis ». Sur l’élément « Approuver », Entrée approuve (avant, Rádix vérifie s’il manque quelque chose).",
      "Utilisez « ← Image X sur Y → », à côté du micro, pour changer d’image. « Accueil » mène directement à votre écran d’accueil."
    ],
    "dica": "L’approbation est toujours manuelle : rien n’est approuvé tout seul, ni par la voix ni par une macro. En tomodensitométrie, l’onglet « Peinture » permet de peindre des structures sur les coupes et de les voir en 3D.",
    "palavras": "curation curer fiche renseigner approuver enregistrer projecteur remplir anonymisation validee validée image suivante modalite modalité choisir file tomodensitometrie periapicale panoramique peinture 3d"
  },
  "curadoriaTeclado": {
    "titulo": "Raccourcis clavier de la curation",
    "resumo": "Toute la curation au clavier, sans souris.",
    "passos": [
      "Espace : ouvre ou met en pause le micro (curation par la voix).",
      "↑ ↓ ou Tab : passent à l’élément suivant/précédent de la fiche.",
      "← → : changent l’option de l’élément éclairé (type, sexe, qualité) ou parcourent les options (dents, erreurs techniques).",
      "Entrée : confirme l’élément éclairé et le projecteur passe au suivant (anonymisation, type, âge, sexe, qualité). Pour les dents et les erreurs, Entrée coche l’option sous le curseur ; ↓ avance. Sur l’élément « Approuver », Entrée fait l’approbation finale.",
      "Pour l’âge, il suffit de taper le nombre et d’appuyer sur Entrée."
    ],
    "palavras": "clavier raccourcis touches espace entree entrée fleches flèches tab curation rapide sans souris"
  },
  "curadoriaVoz": {
    "titulo": "Curation par la voix",
    "resumo": "Appuyez sur Espace, dites l’élément éclairé et le projecteur passe seul au suivant. Pour l’instant, la voix comprend des commandes en portugais.",
    "passos": [
      "Dans la curation, appuyez sur Espace (ou cliquez sur le cercle du micro) pour ouvrir le micro.",
      "Dites la valeur de l’élément éclairé, par exemple : \"ok\" (anonymisation), \"pan\" (type), \"dentes 36 e 37\", \"qualidade boa\".",
      "Faites une courte pause : Rádix comprend, remplit et le projecteur passe à l’élément suivant.",
      "Pour dire qu’il n’y a rien : \"não\", \"sem erro técnico\", \"sem descrição\" ou \"sem observações\".",
      "Texte continu : \"descrição: ...\" et terminez par \"fim\". Commandes : \"desfazer\", \"salvar\", \"próxima seção\"."
    ],
    "dica": "L’audio est transcrit sur le serveur même de Rádix et n’est pas conservé. Les mots proches deviennent un doute que vous confirmez.",
    "palavras": "voix parler micro microphone audio dicter dictee dictée commande parole whisper espace reconnaissance portugais"
  },
  "macrosComoLaudar": {
    "titulo": "Utiliser les macros et le guide « Comment rédiger »",
    "resumo": "Les macros remplissent la fiche avec des phrases toutes faites ; « Comment rédiger » montre le pas à pas.",
    "passos": [
      "À côté du micro, cliquez sur « ⚡ Macros » et choisissez la phrase toute faite (ou dites \"macro <nom>\").",
      "La macro remplit seulement le brouillon : vérifiez et approuvez manuellement.",
      "« Comment rédiger » ouvre un guide par étapes ; les flèches ← → tournent les pages et Échap ferme.",
      "Pour créer ou modifier des macros, utilisez le menu « Macros »."
    ],
    "palavras": "macro macros phrase toute faite modele modèle comment rediger rédiger guide pas a pas compte rendu"
  },
  "descartarSegunda": {
    "titulo": "Écarter une image ou demander un second avis",
    "resumo": "« Écarter » est à côté de Macros ; « Demander un second avis » est en bas de la fiche.",
    "passos": [
      "Image inutilisable : cliquez sur « Écarter » (à côté de Macros) et indiquez le motif.",
      "En cas de doute : en bas de la fiche, cliquez sur « Demander un second avis » et expliquez le motif.",
      "Un autre curateur ouvre la demande dans le menu « Second avis » - l’image en attente s’ouvre pour lui, même avant approbation - et répond « D’accord » ou « En désaccord »."
    ],
    "palavras": "ecarter écarter rejet rejeter supprimer mauvaise image second avis doute autre curateur d accord desaccord désaccord avis"
  },
  "enviarDicom": {
    "titulo": "Envoyer une nouvelle image DICOM",
    "resumo": "Dans « Images reçues », utilisez « Envoyer une image DICOM ».",
    "passos": [
      "Dans le menu, cliquez sur « Images reçues ».",
      "Dans « Envoyer une image DICOM », choisissez le fichier et cliquez sur « Envoyer l’image ».",
      "L’image est anonymisée automatiquement avant d’être disponible, et l’envoi est enregistré dans le journal d’audit.",
      "Elle apparaît ensuite dans la file de curation. La liste montre le statut d’anonymisation et de curation."
    ],
    "palavras": "envoyer charger televerser téléverser dicom nouvelle image importer images recues reçues fichier"
  },
  "vocabulario": {
    "titulo": "Vocabulaire contrôlé",
    "resumo": "Transforme les textes libres répétés en termes officiels (filtre de recherche et voix).",
    "passos": [
      "Dans le menu, cliquez sur « Vocabulaire ».",
      "Dans « Termes libres les plus utilisés », cliquez sur « Promouvoir » pour le texte qui doit devenir un terme officiel.",
      "Indiquez la catégorie et les synonymes et cliquez sur « Créer le terme ».",
      "Vérifiez les fiches suggérées et liez-les au terme. Rien ne devient officiel sans votre approbation."
    ],
    "palavras": "vocabulaire terme officiel synonyme synonymes normaliser standardiser promouvoir termes libres"
  },
  "relatorios": {
    "titulo": "Rapports et indicateurs",
    "resumo": "Chiffres de la curation : collection curée par type, observation et qualité, curations terminées par curateur et vos statistiques du mois.",
    "passos": [
      "Dans le menu, cliquez sur « Rapports ».",
      "Les chiffres de la collection et de « Curations terminées par curateur » ne comptent que les fiches approuvées. Ouvrir une image ne compte pas comme une curation, et les utilisateurs de démonstration sont exclus.",
      "Chaque graphique explique le critère utilisé sous le titre.",
      "Dans « Mes statistiques » apparaissent vos approbations du mois et votre position (sans montrer la performance des autres)."
    ],
    "palavras": "rapport rapports indicateurs statistiques chiffres graphiques productivite productivité quantite quantité critere critère approuvees approuvées terminees terminées curateur collection curee curée"
  },
  "usuarios": {
    "titulo": "Approuver les demandes d’accès et gérer les utilisateurs",
    "resumo": "Sur l’écran « Utilisateurs » : approuver, refuser, créer, modifier, bloquer et supprimer.",
    "passos": [
      "Dans le menu, cliquez sur « Utilisateurs ».",
      "Dans « Demandes d’accès en attente », cliquez sur « Approuver » (en choisissant le profil) ou « Refuser » (avec le motif).",
      "Utilisez « Nouvel utilisateur » pour inscrire quelqu’un directement.",
      "Dans la liste, utilisez « Modifier », « Bloquer/Activer » ou « Supprimer ». L’historique des supprimés se trouve dans « Voir les utilisateurs supprimés »."
    ],
    "palavras": "utilisateurs utilisateur approuver refuser demande acces accès profil bloquer debloquer débloquer supprimer creer créer inscription nouveau"
  },
  "auditoria": {
    "titulo": "Consulter l’audit",
    "resumo": "Journal de qui a fait quoi et quand (connexion, envois, curation, utilisateurs).",
    "passos": [
      "Dans le menu, cliquez sur « Audit ».",
      "Filtrez par action, résultat et période (date de début et de fin) et cliquez sur « Filtrer ».",
      "Cliquez sur « Détails » sur une ligne pour voir l’enregistrement complet."
    ],
    "palavras": "audit journal log enregistrement historique securite sécurité tracabilite traçabilité qui a fait acces accès connexion echec échec"
  },
  "painelIntegracoes": {
    "titulo": "Panneau d’administration, intégrations et paramètres",
    "resumo": "Vue d’ensemble de la plateforme et état des services (Orthanc, OHIF, API...).",
    "passos": [
      "« Panneau d’administration » : totaux, alertes de sécurité et raccourcis de gestion.",
      "« Intégrations » : indique si chaque service est en ligne. Utilisez « Mettre à jour l’état » pour vérifier de nouveau.",
      "« Paramètres » : affiche les paramètres du serveur (lecture seule ; les changements demandent le support technique)."
    ],
    "palavras": "panneau administration integrations intégrations parametres paramètres configuration services etat état en ligne orthanc ohif serveur alerte"
  }
}
