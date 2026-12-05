import { Type, type FunctionDeclaration } from '@google/genai';
import { ASSISTANT_TOOL_NAMES, type AssistantToolName } from './types';

export { ASSISTANT_TOOL_NAMES, type AssistantToolName };

export const TOOL_DECLARATIONS: Record<AssistantToolName, FunctionDeclaration> = {
  inspect_dossiers: {
    name: 'inspect_dossiers',
    description:
      'Recherche et inspecte les dossiers du cabinet DBM (code DBM-26-XXX, bureau Paris/La Rochelle/Marseille, pôle métier, associé, enjeu financier, parties adverses, co-assureurs, experts et encours).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Mot-clé, code dossier (ex: DBM-26-001), client, assuré, RG ou secteur.',
        },
        office: {
          type: Type.STRING,
          description: 'paris, larochelle, marseille ou all.',
        },
        practiceArea: {
          type: Type.STRING,
          description: 'Pôle métier éventuel.',
        },
      },
    },
  },
  check_deadlines_and_prescriptions: {
    name: 'check_deadlines_and_prescriptions',
    description:
      'Liste les délais RPVA, audiences, accédits et prescriptions urgents, ou calcule une date de prescription / délai CPC (art. L.133-6 transport 1 an, L.114-1 assurance 2 ans, 2224 CC 5 ans, 908 CPC 3 mois) avec prorogation art. 642 CPC.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: {
          type: Type.STRING,
          description: 'Code dossier optionnel pour filtrer.',
        },
        startDate: {
          type: Type.STRING,
          description: 'Date de départ YYYY-MM-DD si calcul d’une prescription.',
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
      'Calcule les encours non facturés (WIP), seuils de facturation dépassés, factures émises/en retard et ventilation par bureau ou associé.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        office: {
          type: Type.STRING,
          description: 'paris, larochelle, marseille ou all.',
        },
        dossierCode: {
          type: Type.STRING,
          description: 'Code dossier optionnel.',
        },
      },
    },
  },
  inspect_carpa_and_expenses: {
    name: 'inspect_carpa_and_expenses',
    description:
      'Consulte les fonds tiers CARPA ségrégués (délai bonne fin, disponibles), les débours 0% TVA et les notes de frais sans justificatif.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: {
          type: Type.STRING,
          description: 'Code dossier optionnel.',
        },
      },
    },
  },
  prepare_time_entries: {
    name: 'prepare_time_entries',
    description:
      'Prépare une ou plusieurs cartes de pointage de temps à soumettre à validation humaine (ne modifie jamais la base directement). Utiliser dès que l’avocat dicte des heures sur un ou plusieurs dossiers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entries: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              dossierCode: { type: Type.STRING, description: 'Code dossier ex: DBM-26-001' },
              hours: { type: Type.NUMBER, description: 'Durée en heures décimales (ex: 1.5)' },
              category: {
                type: Type.STRING,
                description:
                  'etude_dossier | redaction_actes | audience_plaidoirie | expertise_accedit | conseil_client | deplacement',
              },
              description: { type: Type.STRING, description: 'Libellé de la diligence' },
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
      'Génère un projet de livrable structuré prêt à exporter en Word (.docx) pour un dossier : note de provisionnement assureur, dire à expert, courrier confrère RPVA ou synthèse exécutive.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dossierCode: { type: Type.STRING, description: 'Code dossier (ex: DBM-26-001)' },
        documentKind: {
          type: Type.STRING,
          description: 'note_provisionnement | dire_expert | courrier_confrere | synthese_dossier',
        },
        focusPoints: { type: Type.STRING, description: 'Instructions ou points à mettre en avant.' },
      },
      required: ['dossierCode', 'documentKind'],
    },
  },
};

export function getAllToolDeclarations(): FunctionDeclaration[] {
  return ASSISTANT_TOOL_NAMES.map((name) => TOOL_DECLARATIONS[name]);
}
