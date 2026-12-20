// Modèles intégrés : structure seule (en-tête, formule d'appel, paragraphes à rédiger, formule de
// politesse). Aucune règle de droit, aucun article, aucun délai, aucun montant : l'avocat rédige.
import type { TemplateKind } from "./types.js";

export interface BuiltinTemplate {
  name: string;
  kind: TemplateKind;
  body: string;
}

/** Nom de la trame utilisée par l'export « Convention d'honoraires ». */
export const CONVENTION_TEMPLATE_NAME = "Convention d'honoraires (trame)";

export const BUILTIN_TEMPLATES: readonly BuiltinTemplate[] = [
  {
    name: "Courrier au client",
    kind: "courrier",
    body: `{{cabinet.nom}}

{{client.nom}}
{{client.adresse}}

Le {{date_du_jour}}

Référence : {{affaire.reference}}
Objet : {{affaire.objet}}

Madame, Monsieur,

[à rédiger : point sur l'affaire]

[à rédiger : suites envisagées]

Je reste à votre disposition pour en discuter.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

{{cabinet.nom}}
`,
  },
  {
    name: "Mise en demeure (trame)",
    kind: "courrier",
    body: `{{cabinet.nom}}

À l'attention de {{partie_adverse}}

Le {{date_du_jour}}

Référence : {{affaire.reference}}
Objet : Mise en demeure — {{affaire.objet}}

Pour le compte de mon client, {{client.nom}},

Madame, Monsieur,

[à rédiger : rappel des faits]

[à rédiger : demande précise adressée à la partie adverse]

[à rédiger : délai accordé et suites en cas de non-exécution]

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

{{cabinet.nom}}
`,
  },
  {
    name: "Lettre à un confrère",
    kind: "courrier",
    body: `{{cabinet.nom}}

À l'attention de {{avocat_adverse}}

Le {{date_du_jour}}

Référence : {{affaire.reference}}
Affaire : {{client.nom}} c. {{partie_adverse}}
Juridiction : {{affaire.juridiction}}

Cher Confrère,

[à rédiger : objet de la lettre]

[à rédiger : propositions ou demandes]

Je vous prie de croire, Cher Confrère, à l'assurance de mes sentiments confraternels.

{{cabinet.nom}}
`,
  },
  {
    name: CONVENTION_TEMPLATE_NAME,
    kind: "convention",
    body: `Entre {{cabinet.nom}}, d'une part,
et {{client.nom}}, demeurant {{client.adresse}}, d'autre part.

Fait le {{date_du_jour}}
Référence : {{affaire.reference}}

Objet de la mission
[à rédiger : mission confiée au cabinet dans l'affaire « {{affaire.objet}} »]

Honoraires
Mode de fixation des honoraires : {{honoraires.mode}}
Taux horaire : {{honoraires.taux_horaire}}
Forfait : {{honoraires.forfait}}
Honoraire de résultat : {{honoraires.resultat}}
[à rédiger : précisions sur les honoraires]

Frais et débours
[à rédiger : frais et débours]

Modalités de règlement
[à rédiger : échéances et modalités de paiement]

Signatures

{{cabinet.nom}}                                {{client.nom}}
`,
  },
];
