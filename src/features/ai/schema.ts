import { Type, type FunctionDeclaration } from '@google/genai';
import { ASSISTANT_TOOL_NAMES, type AssistantToolName } from './types.ts';

export { ASSISTANT_TOOL_NAMES, type AssistantToolName };

export const TOOL_DECLARATIONS: Record<AssistantToolName, FunctionDeclaration> = {
  inspect_dossiers: {
    name: 'inspect_dossiers',
    description:
      'Recherche et inspecte en détail les dossiers du cabinet DBM : code DBM-26-XXX, bureau (Paris, La Rochelle, Marseille), pôle métier, statut, binôme associé/collaborateur, client, assuré, co-assureurs, parties adverses et leurs avocats/confrères, experts judiciaires et sapiteurs, juridiction, N° RG, enjeu, encours, échéances et pièces.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            'Mot-clé libre : code dossier (DBM-26-001), lieu (Miramas, La Pallice, Fos), client (AXA, Chubb, SMABTP), assuré (LogiNord), partie adverse, expert, RG ou thème (incendie, déraillement, vannes, FIE).',
        },
        office: {
          type: Type.STRING,
          description: 'paris, larochelle, marseille ou all.',
        },
        practiceArea: {
          type: Type.STRING,
          description:
            'transport_ferroviaire_routier | risques_industriels_produits | assurances_reassurance | genie_civil_construction | securite_sociale_fie | contentieux_commercial.',
        },
        lawyerName: {
          type: Type.STRING,
          description: 'Nom d’un associé ou collaborateur pour filtrer ses dossiers (ex: Boyer, Marien, Delrue, Magnier).',
        },
        status: {
          type: Type.STRING,
          description: 'instruction | expertise_en_cours | mise_en_etat | plaidoirie_delibere | appel | cloture.',
        },
      },
    },
  },
  inspect_pieces: {
    name: 'inspect_pieces',
    description:
      'Consulte les pièces du bordereau d’un ou plusieurs dossiers et identifie les pièces déjà communiquées au RPVA ou encore en attente de communication.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: {
          type: Type.STRING,
          description: 'Code ou nom du dossier (ex: DBM-26-001 ou Miramas). Laisser vide pour tous les dossiers.',
        },
        onlyUncommunicated: {
          type: Type.BOOLEAN,
          description: 'Si true, renvoie uniquement les pièces non encore communiquées au RPVA.',
        },
      },
    },
  },
  inspect_team_and_offices: {
    name: 'inspect_team_and_offices',
    description:
      'Consulte l’annuaire du cabinet DBM : associés, collaborateurs, taux horaires HT, barreaux, spécialités, charge en dossiers/heures, ainsi que les adresses, téléphones et emails des 3 bureaux (Paris, La Rochelle, Marseille).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lawyerName: {
          type: Type.STRING,
          description: 'Nom ou prénom d’un avocat spécifique (optionnel).',
        },
        office: {
          type: Type.STRING,
          description: 'paris, larochelle, marseille ou all.',
        },
      },
    },
  },
  inspect_invoices_and_payments: {
    name: 'inspect_invoices_and_payments',
    description:
      'Consulte les factures émises, payées, en retard (impayés) et avoirs du cabinet, pour savoir quels clients doivent de l’argent ou suivre les règlements.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: {
          type: Type.STRING,
          description: 'all | en_retard | emise | payee | annulee_par_avoir.',
        },
        dossierCode: {
          type: Type.STRING,
          description: 'Code ou nom de dossier optionnel.',
        },
        clientQuery: {
          type: Type.STRING,
          description: 'Nom de client ou assureur optionnel.',
        },
      },
    },
  },
  check_deadlines_and_prescriptions: {
    name: 'check_deadlines_and_prescriptions',
    description:
      'Liste les délais RPVA, audiences, accédits et prescriptions urgents (filtrables par dossier, bureau, avocat ou horizon en jours), ou calcule une date exacte de prescription / délai CPC (art. L.133-6 transport 1 an, L.114-1 assurance 2 ans, 2224 CC 5 ans, 1792 décennale 10 ans, 538 appel fond 1 mois, 490 appel référé 15j, 908 conclusions appelant 3 mois, L.431-2 FIE 2 ans) avec prorogation art. 642 CPC.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: {
          type: Type.STRING,
          description: 'Code ou nom du dossier optionnel pour filtrer.',
        },
        office: {
          type: Type.STRING,
          description: 'paris, larochelle, marseille ou all.',
        },
        lawyerName: {
          type: Type.STRING,
          description: 'Nom de l’avocat assigné (optionnel).',
        },
        daysHorizon: {
          type: Type.NUMBER,
          description: 'Nombre de jours à venir à filtrer (ex: 7, 10, 30).',
        },
        startDate: {
          type: Type.STRING,
          description: 'Date de départ YYYY-MM-DD pour calculer une prescription ou un délai.',
        },
        ruleId: {
          type: Type.STRING,
          description:
            'transport_l133_6 | assurance_l114_1 | rc_droit_commun_2224 | decennale_1792 | appel_fond_538 | appel_refere_490 | conclusions_appelant_908 | fie_l431_2',
        },
      },
    },
  },
  run_conflict_check: {
    name: 'run_conflict_check',
    description:
      'Vérifie le conflit d’intérêts déontologique RIN sur un nom de société, assureur, assuré ou partie adverse à travers tout le portefeuille DBM.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entityName: {
          type: Type.STRING,
          description: 'Nom exact de l’entité ou compagnie à contrôler.',
        },
        roleSeeking: {
          type: Type.STRING,
          description: 'client ou adverse.',
        },
      },
      required: ['entityName'],
    },
  },
  inspect_billing_and_wip: {
    name: 'inspect_billing_and_wip',
    description:
      'Calcule les encours non facturés (WIP), seuils de facturation dépassés, factures émises/en retard, dossiers co-assurance et ventilation par bureau ou associé.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        office: {
          type: Type.STRING,
          description: 'paris, larochelle, marseille ou all.',
        },
        dossierCode: {
          type: Type.STRING,
          description: 'Code ou nom du dossier optionnel.',
        },
      },
    },
  },
  inspect_carpa_and_expenses: {
    name: 'inspect_carpa_and_expenses',
    description:
      'Consulte les fonds tiers CARPA ségrégués (délai bonne fin, disponibles, réglés), les débours exonérés 0% TVA, les frais 20% TVA et les notes de frais sans justificatif.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: {
          type: Type.STRING,
          description: 'Code ou nom du dossier optionnel.',
        },
      },
    },
  },
  prepare_time_entries: {
    name: 'prepare_time_entries',
    description:
      'Prépare une ou plusieurs cartes de pointage de temps à soumettre à validation humaine (ne modifie jamais la base directement). Utiliser dès que l’avocat dicte ou mentionne des heures passées à enregistrer sur un ou plusieurs dossiers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entries: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              dossierCode: {
                type: Type.STRING,
                description: 'Code dossier (ex: DBM-26-001) ou mot-clé dossier (ex: Miramas, LogiNord).',
              },
              hours: { type: Type.NUMBER, description: 'Durée en heures décimales (ex: 1.5)' },
              category: {
                type: Type.STRING,
                description:
                  'etude_dossier | redaction_actes | audience_plaidoirie | expertise_accedit | conseil_client | deplacement',
              },
              description: { type: Type.STRING, description: 'Libellé précis de la diligence' },
            },
            required: ['dossierCode', 'hours', 'description'],
          },
        },
      },
      required: ['entries'],
    },
  },
  draft_legal_document: {
    name: 'draft_legal_document',
    description:
      'Génère un projet de livrable structuré prêt à copier ou exporter en Word (.docx) pour un dossier : note de provisionnement assureur, dire à expert, courrier confrère RPVA, email de point d’étape client, courrier/email de relance facture impayée ou synthèse exécutive.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: {
          type: Type.STRING,
          description: 'Code dossier (ex: DBM-26-001) ou nom du client/affaire (ex: SMABTP, Miramas).',
        },
        documentKind: {
          type: Type.STRING,
          description:
            'note_provisionnement | dire_expert | courrier_confrere | synthese_dossier | relance_impaye | email_client',
        },
        focusPoints: {
          type: Type.STRING,
          description: 'Instructions ou points spécifiques à mettre en avant.',
        },
      },
      required: ['dossierCode', 'documentKind'],
    },
  },
};

export function getAllToolDeclarations(): FunctionDeclaration[] {
  return ASSISTANT_TOOL_NAMES.map((name) => TOOL_DECLARATIONS[name]);
}
