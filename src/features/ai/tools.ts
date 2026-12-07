import {
  calculateLegalDeadline,
  checkConflictOfInterest,
  computeCabinetKPIs,
  computeDossierFinancials,
  computeOfficeStats,
  formatEur,
  formatHours,
  getUrgentEvents,
  LEGAL_DEADLINE_RULES,
  normalizeTextForMatch,
  roundCents,
  type LegalRuleId,
} from '../../domain/legalRules.ts';
import {
  DOSSIER_STATUS_LABELS,
  OFFICE_DETAILS,
  OFFICE_LABELS,
  PRACTICE_AREA_LABELS,
  TIME_CATEGORY_LABELS,
  type CabinetState,
  type Dossier,
  type Invoice,
  type LawyerProfile,
  type OfficeId,
  type PracticeArea,
  type TimeCategory,
} from '../../domain/types.ts';
import type {
  CopilotActionCard,
  CopilotCardMetric,
  CopilotDraftDocument,
  CopilotResponsePayload,
  CopilotTimeActionCard,
} from './types.ts';

const FRENCH_STOPWORDS = new Set([
  'le', 'la', 'les', 'de', 'du', 'des', 'un', 'une', 'sur', 'pour', 'dans', 'par', 'avec', 'sans',
  'est', 'sont', 'ete', 'etre', 'avoir', 'ont', 'qui', 'que', 'quoi', 'quel', 'quelle', 'quels',
  'quelles', 'ou', 'quand', 'comment', 'combien', 'pourquoi', 'donne', 'donner', 'dis', 'dire',
  'peux', 'peut', 'pouvez', 'voudrais', 'veux', 'besoin', 'savoir', 'voir', 'fais', 'faire',
  'moi', 'nous', 'vous', 'mon', 'ma', 'mes', 'notre', 'nos', 'votre', 'vos', 'son', 'sa', 'ses',
  'ce', 'cet', 'cette', 'ces', 'aux', 'au', 'en', 'et', 'mais', 'donc', 'car', 'pas', 'plus',
  'tout', 'tous', 'toute', 'toutes', 'tres', 'bien', 'peu', 'dossier', 'dossiers', 'affaire',
  'affaires', 'cabinet', 'dbm', 'avocat', 'avocats', 'client', 'clients', 'bonjour', 'salut',
  'merci', 'sil', 'plait', 'svp', 'point', 'info', 'infos', 'information', 'informations',
  'numero', 'num', 'nom', 'date', 'adresse', 'mail', 'email', 'courrier', 'note', 'projet',
  'redige', 'rediger', 'prepare', 'preparer', 'ecris', 'ecrire', 'genere', 'generer', 'relance',
  'facture', 'factures', 'impaye', 'impayes', 'impayee', 'impayees', 'retard', 'encours',
  'heures', 'heure', 'temps', 'piece', 'pieces', 'rpva', 'expert', 'experts', 'adverse', 'adverses',
  'partie', 'parties', 'confrere', 'confreres', 'tribunal', 'juridiction', 'cour', 'audience',
  'audiences', 'delai', 'delais', 'echeance', 'echeances', 'prescription', 'enjeu', 'carpa',
  'frais', 'debours', 'justificatif', 'justificatifs', 'assureur', 'assureurs', 'assure',
  'coassurance', 'provisionnement', 'synthese', 'occupe', 'gere', 'charge', 'responsable',
  'associe', 'collaborateur', 'binome', 'stade', 'statut', 'etat', 'prochaine', 'prochain',
  'prochains', 'urgent', 'urgente', 'urgents', 'urgentes', 'critique', 'critiques', 'semaine',
  'aujourd', 'hui', 'demain', 'mois', 'annee', 'conflit', 'interet', 'interets', 'rin',
  'modifier', 'changer', 'editer', 'mettre', 'jour', 'ajoute', 'ajouter', 'creer', 'ouvrir',
]);

function extractSignificantTokens(text: string): string[] {
  return normalizeTextForMatch(text)
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !FRENCH_STOPWORDS.has(tok));
}

function buildDossierSearchFields(d: Dossier) {
  return {
    code: normalizeTextForMatch(d.code),
    rg: normalizeTextForMatch(d.rgNumber || ''),
    clientRef: normalizeTextForMatch(d.clientReference || ''),
    primary: normalizeTextForMatch(
      `${d.title} ${d.clientName} ${d.insuredParty || ''} ${d.coInsurers.map((c) => c.insurerName).join(' ')}`
    ),
    partiesAndExperts: normalizeTextForMatch(
      `${d.adverseParties.map((a) => `${a.name} ${a.counselName || ''} ${a.counselFirm || ''} ${a.insurerName || ''}`).join(' ')} ${d.experts.map((e) => `${e.name} ${e.firm} ${e.specialty}`).join(' ')}`
    ),
    meta: normalizeTextForMatch(
      `${d.jurisdiction} ${d.proceduralStage} ${d.summary} ${OFFICE_LABELS[d.office]} ${PRACTICE_AREA_LABELS[d.practiceArea]}`
    ),
  };
}

export function findDossierFuzzy(
  query: string,
  dossiers: Dossier[],
  state?: CabinetState
): Dossier | undefined {
  const q = normalizeTextForMatch(query);
  if (!q) return undefined;

  // 1. Direct DBM code match anywhere in the text (e.g. "DBM-26-001", "dbm 26 004", "dossier 007")
  const explicitCode = query.match(/DBM[-\s]?26[-\s]?(\d{3})\b/i);
  if (explicitCode) {
    const found = dossiers.find((d) => d.code.endsWith(explicitCode[1]));
    if (found) return found;
  }
  const shortNum = query.match(/\b(?:dossier|n°|num(?:ero)?|ref)?\s*(00[1-9]|0[1-9]\d)\b/i);
  if (shortNum) {
    const found = dossiers.find((d) => d.code.endsWith(shortNum[1]));
    if (found) return found;
  }

  // 2. Direct RG number match
  const rgMatch = query.match(/\b(?:RG\s*)?(\d{2,4}[/F]\d{4,5})\b/i);
  if (rgMatch) {
    const rgNorm = normalizeTextForMatch(rgMatch[1]);
    const found = dossiers.find((d) => normalizeTextForMatch(d.rgNumber || '').includes(rgNorm));
    if (found) return found;
  }

  // 3. Exact short query match (for tool calls passing a clean name like "AXA XL" or "LogiNord")
  if (q.split(/\s+/).length <= 3) {
    const direct =
      dossiers.find((d) => normalizeTextForMatch(d.code) === q) ||
      dossiers.find((d) => normalizeTextForMatch(d.clientName).includes(q)) ||
      dossiers.find((d) => normalizeTextForMatch(d.insuredParty || '').includes(q)) ||
      dossiers.find((d) => normalizeTextForMatch(d.title).includes(q));
    if (direct) return direct;
  }

  // 4. Token-weighted scoring across all fields
  const tokens = extractSignificantTokens(query);
  if (tokens.length === 0) return undefined;

  let best: Dossier | undefined;
  let bestScore = 0;

  for (const d of dossiers) {
    const fields = buildDossierSearchFields(d);
    let score = 0;
    let strongHits = 0;

    for (const tok of tokens) {
      if (fields.code.includes(tok)) {
        score += 100;
        strongHits++;
      } else if (fields.rg && fields.rg.includes(tok)) {
        score += 80;
        strongHits++;
      } else if (fields.clientRef && fields.clientRef.includes(tok)) {
        score += 70;
        strongHits++;
      } else if (fields.primary.includes(tok)) {
        // Avoid matching pure city names alone as a specific dossier if multiple dossiers share the city
        if (tok === 'paris' || tok === 'marseille' || tok === 'rochelle') {
          score += 6;
        } else {
          score += 25;
          strongHits++;
        }
      } else if (fields.partiesAndExperts.includes(tok)) {
        score += 18;
        strongHits++;
      } else if (fields.meta.includes(tok)) {
        if (tok === 'paris' || tok === 'marseille' || tok === 'rochelle') {
          score += 4;
        } else {
          score += 10;
        }
      }
    }

    if (score > bestScore && (strongHits > 0 || score >= 20)) {
      bestScore = score;
      best = d;
    }
  }

  return best;
}

function findLawyerInText(text: string, lawyers: LawyerProfile[]): LawyerProfile | undefined {
  const n = normalizeTextForMatch(text);
  // Match surname or full name (ignoring direction_financiere unless explicitly asked)
  for (const l of lawyers) {
    if (l.role === 'direction_financiere') continue;
    const parts = normalizeTextForMatch(l.shortName).split(/\s+/).filter((p) => p.length >= 4);
    const fullShort = normalizeTextForMatch(l.shortName);
    if (n.includes(fullShort)) return l;
    // Special handling for Delrue (Baptiste vs Jean-François)
    if (l.id === 'law_b_delrue' && n.includes('baptiste')) return l;
    if (l.id === 'law_jf_delrue' && (n.includes('jean francois') || n.includes('jf delrue'))) return l;
    for (const p of parts) {
      if (p === 'delrue') continue; // disambiguated below
      const re = new RegExp(`\\b${p}\\b`);
      if (re.test(n)) return l;
    }
  }
  if (/\bdelrue\b/.test(n)) {
    return lawyers.find((l) => l.id === 'law_b_delrue');
  }
  return undefined;
}

function detectOfficeInText(text: string): OfficeId | null {
  const n = normalizeTextForMatch(text);
  if (/\brochelle\b|\bpallice\b|\bcharente\b/.test(n)) return 'larochelle';
  if (/\bmarseille\b|\bfos\b|\bberre\b|\bprovence\b|\baix\b/.test(n)) return 'marseille';
  if (/\bparis\b|\bsiege\b/.test(n)) return 'paris';
  return null;
}

function detectPracticeAreaInText(text: string): PracticeArea | null {
  const n = normalizeTextForMatch(text);
  if (/\b(transport|ferroviaire|routier|maritime|fret|train|camion|conteneur)\b/.test(n)) {
    return 'transport_ferroviaire_routier';
  }
  if (/\b(industriel|industriels|produit|produits|incendie|vannes|usine|petrochim)\b/.test(n)) {
    return 'risques_industriels_produits';
  }
  if (/\b(reassurance|assurances)\b/.test(n)) {
    return 'assurances_reassurance';
  }
  if (/\b(construction|btp|genie civil|decennale|quai|beton|chantier)\b/.test(n)) {
    return 'genie_civil_construction';
  }
  if (/\b(fie|faute inexcusable|securite sociale|pole social|cpam|employeur)\b/.test(n)) {
    return 'securite_sociale_fie';
  }
  if (/\b(commercial|rupture brutale|relations commerciales)\b/.test(n)) {
    return 'contentieux_commercial';
  }
  return null;
}

const FRENCH_MONTHS: Record<string, number> = {
  janvier: 1,
  fevrier: 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
};

function parseFrenchDateFromText(text: string): string | null {
  // 1. ISO YYYY-MM-DD
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmy = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${m}-${d}`;
  }

  // 3. "10 mars 2026" or "1er avril 2026"
  const n = normalizeTextForMatch(text);
  const named = n.match(
    /\b(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+(20\d{2})\b/
  );
  if (named) {
    const day = named[1].padStart(2, '0');
    const month = String(FRENCH_MONTHS[named[2]]).padStart(2, '0');
    return `${named[3]}-${month}-${day}`;
  }

  return null;
}

function inferLegalRuleFromText(text: string): LegalRuleId | null {
  const n = normalizeTextForMatch(text);
  if (/\b908\b|conclusions?\s+d\s*appel|conclure\s+en\s+appel/.test(n)) {
    return 'conclusions_appelant_908';
  }
  if (/appel.*refere|refere.*appel|\b490\b/.test(n)) {
    return 'appel_refere_490';
  }
  if (/faire appel|delai d\s*appel|appel.*jugement|jugement.*appel|\b538\b/.test(n)) {
    return 'appel_fond_538';
  }
  if (/decennale|\b1792\b|reception.*ouvrage/.test(n)) {
    return 'decennale_1792';
  }
  if (/\bfie\b|faute inexcusable|\bl\s*431\b|accident du travail/.test(n)) {
    return 'fie_l431_2';
  }
  if (/transport|maritime|ferroviaire|routier|marchandise|connaissement|avarie|\bl\s*133\b/.test(n)) {
    return 'transport_l133_6';
  }
  if (/assurance|police|assureur|\bl\s*114\b/.test(n)) {
    return 'assurance_l114_1';
  }
  if (/droit commun|\b2224\b|responsabilite civile|commerciale/.test(n)) {
    return 'rc_droit_commun_2224';
  }
  return null;
}

function inferTimeCategory(text: string): TimeCategory {
  const n = normalizeTextForMatch(text);
  if (/(accedit|expertise|reunion|constat|miramas|pallice)/.test(n)) return 'expertise_accedit';
  if (/(conclusion|dire|redac|assignation|memoire|protocole|note)/.test(n)) return 'redaction_actes';
  if (/(audience|plaidoirie|pole social|refere|tribunal)/.test(n)) return 'audience_plaidoirie';
  if (/(client|assureur|point|appel|tel|telephone|visio|conference|axa|chubb|smabtp)/.test(n)) {
    return 'conseil_client';
  }
  if (/(trajet|deplacement|tgv|train|km|route)/.test(n)) return 'deplacement';
  return 'etude_dossier';
}

export function executeDeterministicTool(
  toolName: string,
  args: Record<string, unknown>,
  state: CabinetState,
  ctx: { selectedDossierId: string | null; officeFilter: OfficeId | 'all'; currentLawyerId: string }
): {
  result: unknown;
  actionCards?: CopilotActionCard[];
  draftDocument?: CopilotDraftDocument;
  metrics?: CopilotCardMetric[];
} {
  const today = new Date().toISOString().slice(0, 10);

  if (toolName === 'inspect_dossiers') {
    const query = String(args.query || '').trim();
    const office = (args.office as OfficeId | 'all') || 'all';
    const practiceArea = args.practiceArea ? String(args.practiceArea).trim() : '';
    const status = args.status ? String(args.status).trim() : '';
    const lawyerQuery = args.lawyerName ? normalizeTextForMatch(String(args.lawyerName)) : '';

    const matchedLawyer = lawyerQuery
      ? findLawyerInText(lawyerQuery, state.lawyers)
      : undefined;

    let list = state.dossiers.filter((d) => {
      if (office !== 'all' && d.office !== office) return false;
      if (practiceArea && d.practiceArea !== practiceArea) return false;
      if (status && d.status !== status) return false;
      if (matchedLawyer) {
        if (d.leadPartnerId !== matchedLawyer.id && d.collaboratorId !== matchedLawyer.id) {
          return false;
        }
      } else if (lawyerQuery) {
        const lead = state.lawyers.find((l) => l.id === d.leadPartnerId);
        const collab = state.lawyers.find((l) => l.id === d.collaboratorId);
        const names = normalizeTextForMatch(`${lead?.name || ''} ${collab?.name || ''}`);
        if (!names.includes(lawyerQuery)) return false;
      }
      return true;
    });

    if (query) {
      const exactSingle = findDossierFuzzy(query, list, state);
      const tokens = extractSignificantTokens(query);
      const nq = normalizeTextForMatch(query);
      const tokenFiltered = list.filter((d) => {
        const fields = buildDossierSearchFields(d);
        const full = `${fields.code} ${fields.rg} ${fields.clientRef} ${fields.primary} ${fields.partiesAndExperts} ${fields.meta}`;
        if (full.includes(nq)) return true;
        return tokens.length > 0 && tokens.every((t) => full.includes(t));
      });
      if (tokenFiltered.length > 0) {
        list = tokenFiltered;
      } else if (exactSingle) {
        list = [exactSingle];
      } else {
        list = [];
      }
    }

    return {
      result: list.map((d) => {
        const fin = computeDossierFinancials(d, state);
        const lead = state.lawyers.find((l) => l.id === d.leadPartnerId);
        const collab = state.lawyers.find((l) => l.id === d.collaboratorId);
        const dossierEvents = getUrgentEvents(state, 'all', today)
          .filter((e) => e.dossierId === d.id)
          .slice(0, 3)
          .map((e) => ({
            title: e.title,
            dueDate: e.dueDate,
            daysRemaining: e.daysRemaining,
            location: e.location,
            legalBasis: e.legalBasis,
          }));
        const dossierPieces = state.pieces.filter((p) => p.dossierId === d.id);
        const dossierInvoices = state.invoices
          .filter((i) => i.dossierId === d.id)
          .map((i) => ({
            invoiceNumber: i.invoiceNumber,
            recipientName: i.recipientName,
            netPayableTTC: i.netPayableTTC,
            status: i.status,
            dueDate: i.dueDate,
          }));

        return {
          code: d.code,
          title: d.title,
          office: OFFICE_LABELS[d.office],
          practiceArea: PRACTICE_AREA_LABELS[d.practiceArea],
          status: DOSSIER_STATUS_LABELS[d.status],
          leadPartner: lead?.name,
          leadPartnerRateHT: lead?.hourlyRateHT,
          collaborator: collab?.name,
          collaboratorRateHT: collab?.hourlyRateHT,
          clientName: d.clientName,
          clientReference: d.clientReference,
          clientAddress: d.clientAddress,
          insuredParty: d.insuredParty,
          coInsurers: d.coInsurers.map((c) => ({
            insurerName: c.insurerName,
            percentage: c.percentage,
            isLeader: c.isLeader,
            claimReference: c.claimReference,
          })),
          adverseParties: d.adverseParties.map((a) => ({
            name: a.name,
            roleLabel: a.roleLabel,
            insurerName: a.insurerName,
            counselName: a.counselName,
            counselFirm: a.counselFirm,
            counselBarreau: a.counselBarreau,
          })),
          experts: d.experts.map((e) => ({
            name: e.name,
            firm: e.firm,
            specialty: e.specialty,
            kind: e.kind,
          })),
          jurisdiction: d.jurisdiction,
          rgNumber: d.rgNumber,
          proceduralStage: d.proceduralStage,
          summary: d.summary,
          stakeHT: d.stakeHT,
          billingThresholdHT: d.billingThresholdHT,
          unbilledHT: fin.unbilledTotalHT,
          unbilledHours: fin.unbilledHours,
          totalHours: fin.totalHours,
          carpaBalance: fin.carpaBalance,
          thresholdExceeded: fin.thresholdExceeded,
          piecesCount: dossierPieces.length,
          uncommunicatedPiecesCount: dossierPieces.filter((p) => !p.communicatedRPVA).length,
          upcomingEvents: dossierEvents,
          invoices: dossierInvoices,
        };
      }),
    };
  }

  if (toolName === 'inspect_pieces') {
    const code = args.dossierCode ? String(args.dossierCode).trim() : '';
    const onlyUncommunicated = Boolean(args.onlyUncommunicated);
    const targetDossier = code ? findDossierFuzzy(code, state.dossiers, state) : undefined;

    const pieces = state.pieces
      .filter((p) => (targetDossier ? p.dossierId === targetDossier.id : true))
      .filter((p) => (onlyUncommunicated ? !p.communicatedRPVA : true))
      .map((p) => {
        const d = state.dossiers.find((dos) => dos.id === p.dossierId);
        return {
          dossierCode: d?.code || p.dossierId,
          dossierTitle: d?.title || '',
          number: p.number,
          title: p.title,
          pieceDate: p.pieceDate,
          origin: p.origin,
          communicatedRPVA: p.communicatedRPVA,
          communicatedAt: p.communicatedAt,
          notes: p.notes,
        };
      });

    return {
      result: {
        totalPieces: pieces.length,
        uncommunicatedCount: pieces.filter((p) => !p.communicatedRPVA).length,
        pieces,
      },
    };
  }

  if (toolName === 'inspect_team_and_offices') {
    const office = (args.office as OfficeId | 'all') || 'all';
    const lawyerName = args.lawyerName ? String(args.lawyerName).trim() : '';
    const matched = lawyerName ? findLawyerInText(lawyerName, state.lawyers) : undefined;

    const lawyers = state.lawyers
      .filter((l) => l.role !== 'direction_financiere')
      .filter((l) => (office !== 'all' ? l.office === office : true))
      .filter((l) => (matched ? l.id === matched.id : true))
      .map((l) => {
        const assignedDossiers = state.dossiers.filter(
          (d) => d.leadPartnerId === l.id || d.collaboratorId === l.id
        );
        const unbilledHours = roundCents(
          state.timeEntries
            .filter((t) => t.lawyerId === l.id && t.billingStatus === 'a_facturer')
            .reduce((s, t) => s + t.hours, 0)
        );
        return {
          name: l.name,
          title: l.title,
          role: l.role,
          office: OFFICE_LABELS[l.office],
          barreau: l.barreau,
          hourlyRateHT: l.hourlyRateHT,
          email: l.email,
          specialties: l.specialties.map((s) => PRACTICE_AREA_LABELS[s]),
          dossierCodes: assignedDossiers.map((d) => `${d.code} (${d.clientName})`),
          unbilledHours,
        };
      });

    const offices = (Object.entries(OFFICE_DETAILS) as Array<[OfficeId, (typeof OFFICE_DETAILS)[OfficeId]]>)
      .filter(([id]) => (office !== 'all' ? id === office : true))
      .map(([id, details]) => ({
        office: OFFICE_LABELS[id],
        ...details,
      }));

    return { result: { lawyers, offices } };
  }

  if (toolName === 'inspect_invoices_and_payments') {
    const status = String(args.status || 'all');
    const code = args.dossierCode ? String(args.dossierCode).trim() : '';
    const clientQuery = args.clientQuery ? normalizeTextForMatch(String(args.clientQuery)) : '';
    const targetDossier = code ? findDossierFuzzy(code, state.dossiers, state) : undefined;

    const filtered = state.invoices.filter((inv) => {
      if (status !== 'all' && inv.status !== status) return false;
      if (targetDossier && inv.dossierId !== targetDossier.id) return false;
      if (clientQuery && !normalizeTextForMatch(inv.recipientName).includes(clientQuery)) return false;
      return true;
    });

    const totalOverdueTTC = roundCents(
      filtered.filter((i) => i.status === 'en_retard').reduce((s, i) => s + i.netPayableTTC, 0)
    );
    const totalPendingTTC = roundCents(
      filtered
        .filter((i) => i.status === 'emise' || i.status === 'en_retard')
        .reduce((s, i) => s + i.netPayableTTC, 0)
    );
    const totalPaidTTC = roundCents(
      filtered.filter((i) => i.status === 'payee').reduce((s, i) => s + i.netPayableTTC, 0)
    );

    return {
      result: {
        totalOverdueTTC,
        totalPendingTTC,
        totalPaidTTC,
        invoices: filtered.map((i) => ({
          invoiceNumber: i.invoiceNumber,
          dossierCode: i.dossierCode,
          recipientName: i.recipientName,
          subject: i.subject,
          issueDate: i.issueDate,
          dueDate: i.dueDate,
          netPayableTTC: i.netPayableTTC,
          status: i.status,
          paidDate: i.paidDate,
          sharePercentage: i.sharePercentage,
        })),
      },
    };
  }

  if (toolName === 'check_deadlines_and_prescriptions') {
    const startDate = args.startDate ? String(args.startDate) : undefined;
    const ruleId = args.ruleId ? (String(args.ruleId) as LegalRuleId) : undefined;
    let calculation = null;
    if (startDate && ruleId && LEGAL_DEADLINE_RULES.some((r) => r.id === ruleId)) {
      calculation = calculateLegalDeadline(startDate, ruleId);
    }

    const office = (args.office as OfficeId | 'all') || 'all';
    const targetDossier = args.dossierCode
      ? findDossierFuzzy(String(args.dossierCode), state.dossiers, state)
      : undefined;
    const matchedLawyer = args.lawyerName
      ? findLawyerInText(String(args.lawyerName), state.lawyers)
      : undefined;
    const daysHorizon = typeof args.daysHorizon === 'number' ? args.daysHorizon : undefined;

    const urgent = getUrgentEvents(state, office, today).filter((e) => {
      if (targetDossier && e.dossierId !== targetDossier.id) return false;
      if (matchedLawyer && e.assignedToId !== matchedLawyer.id) return false;
      if (daysHorizon !== undefined && e.daysRemaining > daysHorizon) return false;
      return true;
    });

    return {
      result: {
        calculation,
        availableRules: LEGAL_DEADLINE_RULES.map((r) => ({
          id: r.id,
          label: r.label,
          legalBasis: r.legalBasis,
        })),
        urgentEvents: urgent.slice(0, 12).map((e) => {
          const assigned = state.lawyers.find((l) => l.id === e.assignedToId);
          return {
            dossierCode: e.dossierCode,
            kind: e.kind,
            title: e.title,
            dueDate: e.dueDate,
            dueTime: e.dueTime,
            daysRemaining: e.daysRemaining,
            urgency: e.urgency,
            legalBasis: e.legalBasis,
            location: e.location,
            assignedTo: assigned?.name,
            notes: e.notes,
          };
        }),
      },
    };
  }

  if (toolName === 'run_conflict_check') {
    const entityName = String(args.entityName || '');
    const roleSeeking = args.roleSeeking === 'adverse' ? 'adverse' : 'client';
    const report = checkConflictOfInterest([entityName], state.dossiers, roleSeeking);
    return { result: report };
  }

  if (toolName === 'inspect_billing_and_wip') {
    const office = (args.office as OfficeId | 'all') || 'all';
    const targetDossier = args.dossierCode
      ? findDossierFuzzy(String(args.dossierCode), state.dossiers, state)
      : undefined;
    const kpis = computeCabinetKPIs(state, office);
    const officeBreakdown = computeOfficeStats(state);
    const thresholdAlerts = state.dossiers
      .filter((d) => (office === 'all' || d.office === office) && (!targetDossier || d.id === targetDossier.id))
      .map((d) => ({ dossier: d, fin: computeDossierFinancials(d, state) }))
      .filter((x) => (targetDossier ? true : x.fin.thresholdExceeded))
      .map((x) => ({
        code: x.dossier.code,
        title: x.dossier.title,
        clientName: x.dossier.clientName,
        unbilledHT: x.fin.unbilledTotalHT,
        unbilledHours: x.fin.unbilledHours,
        thresholdHT: x.dossier.billingThresholdHT,
        thresholdExceeded: x.fin.thresholdExceeded,
        coInsurance: x.dossier.coInsurers.length >= 2,
      }));
    const overdue = state.invoices
      .filter((i) => i.status === 'en_retard')
      .map((i) => ({
        invoiceNumber: i.invoiceNumber,
        dossierCode: i.dossierCode,
        recipientName: i.recipientName,
        netPayableTTC: i.netPayableTTC,
        dueDate: i.dueDate,
      }));

    return {
      result: {
        kpis,
        officeBreakdown,
        thresholdAlerts,
        overdueInvoices: overdue,
      },
    };
  }

  if (toolName === 'inspect_carpa_and_expenses') {
    const code = args.dossierCode ? String(args.dossierCode) : '';
    const targetDossier = code ? findDossierFuzzy(code, state.dossiers, state) : undefined;
    const carpa = state.carpaMovements.filter((c) =>
      targetDossier ? c.dossierId === targetDossier.id : true
    );
    const expenses = state.expenses.filter((e) =>
      targetDossier ? e.dossierId === targetDossier.id : true
    );
    const missingReceipts = expenses.filter((e) => !e.hasReceipt);
    const deboursTotal = roundCents(
      expenses
        .filter((e) => e.kind === 'debours_exonere_tva')
        .reduce((s, e) => s + e.amountHT, 0)
    );
    const fraisHTTotal = roundCents(
      expenses
        .filter((e) => e.kind === 'frais_refacturable_tva')
        .reduce((s, e) => s + e.amountHT, 0)
    );
    return {
      result: {
        carpaMovements: carpa,
        missingReceipts: missingReceipts.map((m) => ({
          dossierCode: m.dossierCode,
          label: m.label,
          supplier: m.supplier,
          totalTTC: m.totalTTC,
          date: m.date,
        })),
        deboursExoneresTotal: deboursTotal,
        fraisRefacturablesHTTotal: fraisHTTotal,
      },
    };
  }

  if (toolName === 'prepare_time_entries') {
    const rawEntries = Array.isArray(args.entries) ? args.entries : [];
    const cards: CopilotTimeActionCard[] = [];
    const lawyer = state.lawyers.find((l) => l.id === ctx.currentLawyerId);

    for (let i = 0; i < rawEntries.length; i++) {
      const item = rawEntries[i] as Record<string, unknown>;
      const codeOrHint = String(item.dossierCode || '');
      const dossier =
        findDossierFuzzy(codeOrHint, state.dossiers, state) ||
        state.dossiers.find((d) => d.id === ctx.selectedDossierId) ||
        state.dossiers[0];
      if (!dossier) continue;

      const hours = Math.max(0.25, roundCents(Number(item.hours) || 1));
      const cat =
        (item.category as TimeCategory) || inferTimeCategory(String(item.description || ''));
      const rate =
        dossier.hourlyRateOverride ||
        (lawyer && lawyer.hourlyRateHT > 0 ? lawyer.hourlyRateHT : undefined) ||
        state.lawyers.find((l) => l.id === dossier.leadPartnerId)?.hourlyRateHT ||
        390;

      cards.push({
        id: `act-time-${Date.now()}-${i}`,
        actionType: 'time_entry',
        dossierId: dossier.id,
        dossierCode: dossier.code,
        dossierTitle: dossier.title,
        hours,
        category: cat,
        date: today,
        description: String(item.description || 'Diligence enregistrée via DBM Copilot'),
        estimatedHT: roundCents(hours * rate),
        status: 'pending',
      });
    }

    return {
      result: { preparedCount: cards.length, cards },
      actionCards: cards,
    };
  }

  if (toolName === 'draft_legal_document') {
    const code = String(args.dossierCode || '');
    const kind =
      (args.documentKind as CopilotDraftDocument['documentKind']) || 'note_provisionnement';
    const overdueInvoice =
      kind === 'relance_impaye'
        ? state.invoices.find(
            (inv) =>
              inv.status === 'en_retard' &&
              (!code ||
                normalizeTextForMatch(`${inv.dossierCode} ${inv.recipientName}`).includes(
                  normalizeTextForMatch(code)
                ))
          ) || state.invoices.find((inv) => inv.status === 'en_retard')
        : undefined;

    const dossier =
      findDossierFuzzy(code, state.dossiers, state) ||
      (overdueInvoice ? state.dossiers.find((d) => d.id === overdueInvoice.dossierId) : undefined) ||
      state.dossiers.find((d) => d.id === ctx.selectedDossierId) ||
      state.dossiers[0];

    if (!dossier) {
      return { result: { error: 'Aucun dossier sélectionné.' } };
    }

    const fin = computeDossierFinancials(dossier, state);
    const lead = state.lawyers.find((l) => l.id === dossier.leadPartnerId);
    const collab = state.lawyers.find((l) => l.id === dossier.collaboratorId);
    const nextEvent = getUrgentEvents(state, 'all', today).find((e) => e.dossierId === dossier.id);

    const draft = buildDeterministicDraftDocument(dossier, kind, {
      leadName: lead?.name || 'Me Étienne Boyer',
      collabName: collab?.name || '',
      unbilledHT: fin.unbilledTotalHT,
      nextEventTitle: nextEvent
        ? `${nextEvent.title} (${nextEvent.dueDate})`
        : dossier.proceduralStage,
      focusPoints: String(args.focusPoints || ''),
      overdueInvoice,
    });

    return {
      result: { title: draft.title, dossierCode: dossier.code, readyForWordExport: true },
      draftDocument: draft,
    };
  }

  return { result: { error: `Outil inconnu : ${toolName}` } };
}

export function buildDeterministicDraftDocument(
  dossier: Dossier,
  kind: CopilotDraftDocument['documentKind'],
  ctx: {
    leadName: string;
    collabName: string;
    unbilledHT: number;
    nextEventTitle: string;
    focusPoints?: string;
    overdueInvoice?: Invoice;
  }
): CopilotDraftDocument {
  const adverseList = dossier.adverseParties
    .map(
      (a) =>
        `- ${a.name} (${a.roleLabel})${a.counselFirm ? ` — Conseil : ${a.counselName} (${a.counselFirm})` : ''}`
    )
    .join('\n');
  const coInsurerText =
    dossier.coInsurers.length > 0
      ? dossier.coInsurers
          .map((c) => `${c.insurerName} (${c.percentage}%${c.isLeader ? ', Apériteur' : ''})`)
          .join(' / ')
      : dossier.clientName;

  if (kind === 'relance_impaye') {
    const inv = ctx.overdueInvoice;
    const invLabel = inv
      ? `Facture n° ${inv.invoiceNumber} du ${inv.issueDate} (échéance au ${inv.dueDate}) d’un montant net à payer de ${formatEur(inv.netPayableTTC)} TTC`
      : `Note d’honoraires relative au dossier ${dossier.code}`;
    return {
      id: `draft-${Date.now()}`,
      title: `Relance Facture Impayée — ${inv?.invoiceNumber || dossier.code}`,
      dossierId: dossier.id,
      dossierCode: dossier.code,
      documentKind: 'relance_impaye',
      content: `Objet : Relance courtoise de règlement — ${inv?.invoiceNumber || dossier.code} (${dossier.title})\nÀ l’attention de : ${inv?.recipientName || dossier.clientName}\nRéf. Sinistre / Client : ${inv?.recipientReference || dossier.clientReference || 'N/C'}\n\nMadame, Monsieur,\n\nSauf erreur ou omission de notre part, nous constatons que la note d’honoraires suivante demeure à ce jour en attente de règlement :\n\n• ${invLabel}\n• Dossier DBM : ${dossier.code} — ${dossier.title}\n\nNous vous remercions de bien vouloir nous confirmer la date de mise en paiement ou de procéder au virement correspondant sur le compte du Cabinet DBM Avocats en rappelant la référence ${inv?.invoiceNumber || dossier.code}.\n\nSi votre règlement venait de partir, nous vous prions de ne pas tenir compte de la présente relance.\n\nRestant à votre entière disposition,\n\n${ctx.leadName}\nCabinet DBM Avocats (Delrue Boyer Marien)`,
    };
  }

  if (kind === 'email_client') {
    return {
      id: `draft-${Date.now()}`,
      title: `Point d’étape Client / Assureur — ${dossier.code}`,
      dossierId: dossier.id,
      dossierCode: dossier.code,
      documentKind: 'email_client',
      content: `Objet : Point d’avancement — ${dossier.code} | ${dossier.title}\nDestinataire : ${coInsurerText}\nRéf. Client : ${dossier.clientReference || 'N/C'}\n\nMadame, Monsieur,\n\nJe reviens vers vous pour vous faire un point actualisé sur le dossier cité en référence (${dossier.jurisdiction}${dossier.rgNumber ? ` — ${dossier.rgNumber}` : ''}).\n\n• Stade actuel : ${dossier.proceduralStage}\n• Prochaine échéance : ${ctx.nextEventTitle}\n• Enjeu financier suivi : ${formatEur(dossier.stakeHT)}\n\nSynthèse de la situation :\n${dossier.summary}\n${ctx.focusPoints ? `\nPrécision complémentaire : ${ctx.focusPoints}\n` : ''}\nNous restons à votre disposition pour en échanger de vive voix à votre convenance.\n\nBien cordialement,\n\n${ctx.leadName}${ctx.collabName ? ` & ${ctx.collabName}` : ''}\nCabinet DBM Avocats`,
    };
  }

  if (kind === 'dire_expert') {
    return {
      id: `draft-${Date.now()}`,
      title: `Projet de Dire à Expert — ${dossier.code}`,
      dossierId: dossier.id,
      dossierCode: dossier.code,
      documentKind: kind,
      content: `DIRE À MONSIEUR L’EXPERT JUDICIAIRE\n\nDossier : ${dossier.code} — ${dossier.title}\nJuridiction : ${dossier.jurisdiction} (${dossier.rgNumber || 'RG en cours'})\nPour : ${dossier.clientName}${dossier.insuredParty ? ` et son assurée ${dossier.insuredParty}` : ''}\nAyant pour avocat : ${ctx.leadName} (Cabinet DBM Avocats)\n\nI. RAPPEL DU CADRE TECHNIQUE ET PROCÉDURAL\n\nÀ la suite du précédent accédit et des constatations contradictoires versées aux débats, les concluantes entendent formuler les observations techniques suivantes sur la chronologie causale du sinistre (${formatEur(dossier.stakeHT)} d’enjeu estimé).\n\nII. ANALYSE DES CAUSES ET IMPUTABILITÉ\n\n${dossier.summary}\n${ctx.focusPoints ? `\nFocus complémentaire : ${ctx.focusPoints}\n` : ''}\nIII. DEMANDES COMPLÉMENTAIRES À L’EXPERT\n\n1. Annexer au pré-rapport l’ensemble des extractions techniques et pièces communiquées par le sapiteur.\n2. Distinguer formellement la part liée à un défaut de maintenance ou de conception de l’éventuel aléa d’exploitation.\n3. Fixer un délai de 30 jours aux parties pour formuler leurs dires récapitulatifs avant dépôt du rapport définitif.\n\nSous toutes réserves — ${ctx.leadName}, Avocat Associé.`,
    };
  }

  if (kind === 'courrier_confrere') {
    const firstAdv = dossier.adverseParties[0];
    return {
      id: `draft-${Date.now()}`,
      title: `Courrier Confrère / RPVA — ${dossier.code}`,
      dossierId: dossier.id,
      dossierCode: dossier.code,
      documentKind: kind,
      content: `Paris, le ${new Date().toLocaleDateString('fr-FR')}\n\nÀ l’attention de ${firstAdv?.counselName || 'Mon Cher Confrère'} (${firstAdv?.counselFirm || 'Cabinet adverse'})\nPar RPVA / Lettre officielle\n\nAffaire : ${dossier.insuredParty || dossier.clientName} c/ ${firstAdv?.name || 'Parties adverses'}\nNos Réf. : ${dossier.code} — ${dossier.rgNumber || ''}\n\nMon Cher Confrère,\n\nJe reviens vers vous dans le cadre de la procédure pendante devant ${dossier.jurisdiction} (${dossier.proceduralStage}).\n\nConformément au principe du contradictoire (art. 15 et 16 CPC), je vous prie de bien vouloir trouver sous bordereau actualisé les nouvelles pièces techniques de mon client, et vous invite à nous confirmer votre position sur la prochaine échéance fixée au ${ctx.nextEventTitle}.\n${ctx.focusPoints ? `\nPrécision : ${ctx.focusPoints}\n` : ''}\nJe vous prie de croire, Mon Cher Confrère, à l’expression de mes sentiments confraternels les plus dévoués.\n\n${ctx.leadName}\nCabinet DBM (Delrue Boyer Marien)`,
    };
  }

  return {
    id: `draft-${Date.now()}`,
    title: `Note de Synthèse & Provisionnement Assureur — ${dossier.code}`,
    dossierId: dossier.id,
    dossierCode: dossier.code,
    documentKind: kind === 'synthese_dossier' ? 'synthese_dossier' : 'note_provisionnement',
    content: `CONFIDENTIEL — SECRET PROFESSIONNEL DE L’AVOCAT\nNOTE D’ACTUALISATION & DE PROVISIONNEMENT ASSUREUR\n\nRéférence DBM : ${dossier.code} | Réf. Sinistre : ${dossier.clientReference || 'N/C'}\nDestinataire : ${coInsurerText}\nBinôme en charge : ${ctx.leadName} & ${ctx.collabName}\nJuridiction : ${dossier.jurisdiction} (${dossier.rgNumber || 'RG en cours'})\n\n1. SYNTHÈSE EXÉCUTIVE DU SINISTRE\n${dossier.summary}\n\n2. EXPOSITION FINANCIÈRE & RECOMMANDATION DE RÉSERVE\n- Enjeu réclamé / évalué : ${formatEur(dossier.stakeHT)}\n- Niveau d’exposition estimé en défense : sous réserve des conclusions du rapport d’expertise en cours, il est recommandé de maintenir une provision technique adaptée au périmètre de garantie et aux appels en garantie engagés contre :\n${adverseList || '- Tiers responsables identifiés'}\n\n3. ÉTAT DE LA PROCÉDURE & PROCHAINE ÉCHÉANCE\n- Stade actuel : ${dossier.proceduralStage}\n- Prochain jalon critique : ${ctx.nextEventTitle}\n- Encours honoraires/frais non encore facturé sur le dossier : ${formatEur(ctx.unbilledHT)}\n${ctx.focusPoints ? `\n4. POINTS PARTICULIERS\n${ctx.focusPoints}\n` : ''}\nNous restons à votre entière disposition pour toute conférence de sinistre.\n\n${ctx.leadName} — Associé, Cabinet DBM Avocats.`,
  };
}

// Normalise les durées françaises courantes ("une heure", "demi-heure", "2 heures 30", "45 minutes")
function normalizeFrenchDurations(text: string): string {
  return text
    .replace(/\btrois\s+quarts\s+d['’]heure\b/gi, '45 min')
    .replace(/\bun\s+quart\s+d['’]heure\b/gi, '15 min')
    .replace(/\bune\s+demi[-\s]?heure\b/gi, '30 min')
    .replace(/\bdemi[-\s]?heure\b/gi, '30 min')
    .replace(/\bune\s+heure\s+et\s+demie?\b/gi, '1h30')
    .replace(/\bdeux\s+heures\s+et\s+demie?\b/gi, '2h30')
    .replace(/\bune\s+heure\b/gi, '1h')
    .replace(/\bdeux\s+heures\b/gi, '2h')
    .replace(/\btrois\s+heures\b/gi, '3h')
    .replace(/\bquatre\s+heures\b/gi, '4h')
    .replace(/\b(\d+)\s*heures?\s*(?:et\s*)?(\d{1,2})\b/gi, '$1h$2')
    .replace(/\b(\d+(?:[.,]\d+)?)\s*heures?\b/gi, '$1h')
    .replace(/\b(\d+)\s*minutes?\b/gi, '$1 min');
}

// Parseur intelligent en français pour dictée multi-dossiers (sans confondre avec "audience à 14h")
function parseMultiDossierTimeDictation(
  prompt: string,
  state: CabinetState,
  selectedDossierId: string | null,
  currentLawyerId: string
): CopilotTimeActionCard[] {
  const nPrompt = normalizeTextForMatch(prompt);

  // Ne jamais déclencher le pointage sur une question d'agenda ("audience à 14h", "rendez-vous à 9h30")
  if (/(?:\ba\s+\d{1,2}\s*h\b|audience|rendez.?vous|horaire|quelle heure)/.test(nPrompt) && !/(point|enregistr|saisi|passe|note\s+\d|ajoute\s+\d)/.test(nPrompt)) {
    return [];
  }

  // Exiger un verbe ou intention claire de pointage / temps passé
  const hasLoggingIntent =
    /\b(pointe|pointer|enregistre|enregistrer|note|noter|saisis|saisir|ajoute|ajouter|impute|imputer|passe|passee|passes|travaille|consacre|facture\s+\d|diligence)\b/.test(
      nPrompt
    );
  if (!hasLoggingIntent) return [];

  const normalizedPrompt = normalizeFrenchDurations(prompt);
  const durationRegex = /(\d+(?:[.,]\d+)?\s*h(?:\s*\d{1,2})?|\d+\s*(?:min|mn))\b/gi;
  const matches = [...normalizedPrompt.matchAll(durationRegex)];
  if (matches.length === 0) return [];

  const today = new Date().toISOString().slice(0, 10);
  const lawyer = state.lawyers.find((l) => l.id === currentLawyerId);
  const cards: CopilotTimeActionCard[] = [];

  const segments = normalizedPrompt
    .split(/\s*(?:\bet\b|;|,)\s*/i)
    .filter((s) => s.trim().length > 0);
  const segmentsWithDuration = segments.filter((s) =>
    /(\d+(?:[.,]\d+)?\s*h(?:\s*\d{1,2})?|\d+\s*(?:min|mn))\b/i.test(s)
  );
  const targetSegments = segmentsWithDuration.length > 0 ? segmentsWithDuration : [normalizedPrompt];

  for (let i = 0; i < targetSegments.length; i++) {
    const seg = targetSegments[i];
    const hMin = seg.match(/(\d+)\s*h\s*(\d{1,2})\b/i);
    const hDec = seg.match(/(\d+(?:[.,]\d+)?)\s*h\b/i);
    const minOnly = seg.match(/(\d+)\s*(?:min|mn)\b/i);

    let hours = 0;
    if (hMin) {
      hours = roundCents(parseInt(hMin[1], 10) + parseInt(hMin[2], 10) / 60);
    } else if (hDec) {
      hours = roundCents(parseFloat(hDec[1].replace(',', '.')));
    } else if (minOnly) {
      hours = roundCents(parseInt(minOnly[1], 10) / 60);
    }
    if (hours <= 0 || hours > 24) continue;

    let dossier = findDossierFuzzy(seg, state.dossiers, state);
    if (!dossier && selectedDossierId) {
      dossier = state.dossiers.find((d) => d.id === selectedDossierId);
    }
    if (!dossier) {
      dossier = findDossierFuzzy(prompt, state.dossiers, state) || state.dossiers[0];
    }
    if (!dossier) continue;

    const category = inferTimeCategory(seg);
    const rate =
      dossier.hourlyRateOverride ||
      (lawyer && lawyer.hourlyRateHT > 0 ? lawyer.hourlyRateHT : undefined) ||
      state.lawyers.find((l) => l.id === dossier.leadPartnerId)?.hourlyRateHT ||
      390;

    const cleanedDesc = seg
      .replace(
        /^\s*(?:j['’]ai\s+pass[eé]|pointe|pointer|enregistre|enregistrer|note|noter|ajoute|ajouter|saisis|saisir)\s+/i,
        ''
      )
      .replace(/(\d+(?:[.,]\d+)?\s*h(?:\s*\d{1,2})?|\d+\s*(?:min|mn))\b/gi, '')
      .replace(/\b(?:sur|dans|pour)\s+(?:le\s+dossier\s+)?(?:DBM[-\s]?26[-\s]?\d{3}|\d{3})\b/gi, '')
      .replace(/^\s*(?:de|d['’]|en|a|à)\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    cards.push({
      id: `offline-time-${Date.now()}-${i}`,
      actionType: 'time_entry',
      dossierId: dossier.id,
      dossierCode: dossier.code,
      dossierTitle: dossier.title,
      hours,
      category,
      date: today,
      description: cleanedDesc
        ? `${cleanedDesc.charAt(0).toUpperCase()}${cleanedDesc.slice(1)}`
        : `${TIME_CATEGORY_LABELS[category]} — ${dossier.code}`,
      estimatedHT: roundCents(hours * rate),
      status: 'pending',
    });
  }

  return cards;
}

function buildAppHelpResponse(n: string): CopilotResponsePayload | null {
  const isHowTo =
    /\b(comment|ou\s+est|ou\s+se\s+trouve|ou\s+cliquer|ou\s+aller|je\s+ne\s+trouve\s+pas|je\s+vois\s+pas|mode\s+d\s*emploi|aide\s+application|utiliser\s+l\s*app)\b/.test(
      n
    );
  if (!isHowTo) return null;

  if (/(modifi|chang|edit|corrig|mettre a jour).*dossier|infos?.*dossier/.test(n)) {
    return {
      mode: 'offline',
      text: `**Comment modifier les informations d’un dossier ?**\n\nVous avez deux accès directs :\n1. **Depuis la fiche d’un dossier** : ouvrez le dossier puis cliquez sur le bouton **« Modifier le dossier »** en haut à droite (ou cliquez sur **Modifier / Gérer** sur les blocs *Exposé des faits*, *Client & Co-Assurance*, *Parties adverses* ou *Experts*).\n2. **Depuis la liste Portefeuille / Dossiers** : cliquez sur l’icône **crayon** à gauche du bouton **« Ouvrir »** sur la ligne du dossier.\n\nVous pouvez modifier l’intitulé, le N° RG, la juridiction, le statut, le binôme, le client, l’enjeu, les quotes-parts co-assurance, les parties adverses (avec contrôle RIN) et les experts.`,
      suggestedFollowUps: [
        'Quels sont les dossiers actifs à Paris ?',
        'Fais-moi un point sur les urgences de la semaine',
      ],
    };
  }

  if (/(factur|co.?assur|avoir|honoraires)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Comment émettre une facture (y compris en co-assurance) ?**\n\n1. Allez dans l’onglet **Honoraires & Factures** (ou cliquez sur **« Facturer »** depuis une fiche dossier).\n2. Sélectionnez le dossier et cochez les diligences et frais/débours à inclure (les débours sont automatiquement à **0% TVA**, les frais et honoraires à **20% TVA**).\n3. Si le dossier comporte un pool co-assurance (ex: AXA XL 60% / Allianz 40%), activez la **ventilation co-assurance** pour générer automatiquement une facture distincte par compagnie.\n4. Vous pouvez aussi télécharger la note en **Word (.docx)** ou l’export comptable en **Excel** et émettre un **Avoir** si nécessaire.`,
    };
  }

  if (/(point|temps|chrono|heures|diligence)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Comment pointer du temps rapidement ?**\n\nVous disposez de **4 façons simples** :\n1. **Chronomètre en direct** : cliquez sur **« Chrono sur ce dossier »** (ou sur la barre haute), puis arrêtez-le pour enregistrer la diligence.\n2. **Pointage flash (+30m)** : depuis le Cockpit, un clic ajoute 30 minutes avec bouton **Annuler**.\n3. **Bouton « + Saisie rapide »** ou onglet **Pointage Temps**.\n4. **Dictée dans DBM Copilot** : écrivez ou dictez simplement _« J’ai passé 1h30 sur le dossier Miramas avec l’expert »_ puis cliquez sur **Valider**.`,
    };
  }

  if (/(carpa|debours|frais|justificatif|kilometr)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Comment enregistrer des frais, débours ou fonds CARPA ?**\n\n1. Ouvrez l’onglet **Frais, CARPA & TVA** (ou le volet **4. Frais & CARPA** d’un dossier).\n2. Utilisez **« + Frais / Débours »** en choisissant *Frais refacturables (TVA 20%)* ou *Débours exonérés (0% TVA)* ; les indemnités kilométriques sont calculées automatiquement.\n3. Les fonds tiers **CARPA** sont strictement ségrégués du chiffre d’affaires du cabinet avec suivi du délai de bonne fin.`,
    };
  }

  if (/(bordereau|piece|word|docx|excel|export)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Comment générer un Bordereau de pièces ou un export Word / Excel ?**\n\n• **Bordereau de pièces (.docx)** : ouvrez un dossier → volet **5. Pièces & Bordereau** → ajoutez vos pièces (numérotation automatique) puis cliquez sur **« Télécharger Bordereau (.docx) »**.\n• **Note assureur / Dire à expert (.docx)** : volet **6. Écrits & Livrables** ou demandez-le directement ici dans **DBM Copilot**.\n• **Exports Excel** : disponibles dans **Honoraires & Factures** et **Frais, CARPA & TVA**.`,
    };
  }

  if (/(conflit|rin|ouvrir.*dossier|nouveau dossier|creer.*dossier)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Comment ouvrir un dossier et vérifier un conflit d’intérêts RIN ?**\n\n1. Cliquez sur **« Nouveau dossier (Contrôle RIN) »** depuis le Cockpit ou **« Ouvrir un dossier »** dans l’onglet Dossiers.\n2. Dès que vous saisissez le nom du client, de l’assuré ou de la partie adverse, le **contrôle déontologique RIN** vérifie automatiquement tous les dossiers des 3 bureaux (Paris, La Rochelle, Marseille).\n3. Vous pouvez aussi me demander directement ici : _« Peut-on défendre SNCF Réseau ? »_.`,
    };
  }

  return {
    mode: 'offline',
    text: `**Guide express de votre espace DBM Avocats**\n\n• **Modifier un dossier** : ouvrez le dossier → bouton **« Modifier le dossier »** (ou icône crayon dans la liste des dossiers).\n• **Pointer du temps** : chrono en haut, bouton **« Pointer »**, ou dictez-le ici.\n• **Facturer & co-assurance** : onglet **Honoraires & Factures**.\n• **Frais, débours 0% TVA & CARPA** : onglet **Frais, CARPA & TVA**.\n• **Délais & prescriptions** : onglet **Agenda & Prescriptions**.\n• **Recherche rapide** : raccourci **Ctrl+K** (ou **Cmd+K** sur Mac).`,
  };
}

function answerSpecificDossierQuestion(
  dossier: Dossier,
  n: string,
  state: CabinetState,
  today: string
): CopilotResponsePayload {
  const fin = computeDossierFinancials(dossier, state);
  const lead = state.lawyers.find((l) => l.id === dossier.leadPartnerId);
  const collab = state.lawyers.find((l) => l.id === dossier.collaboratorId);
  const events = getUrgentEvents(state, 'all', today).filter((e) => e.dossierId === dossier.id);
  const pieces = state.pieces
    .filter((p) => p.dossierId === dossier.id)
    .sort((a, b) => a.number - b.number);
  const invoices = state.invoices.filter((i) => i.dossierId === dossier.id);
  const carpa = state.carpaMovements.filter((c) => c.dossierId === dossier.id);

  // A. Parties adverses & avocats/confrères adverses
  if (/(adverse|adverses|contre qui|confrere|avocat adverse|cabinet adverse|qui attaque|defendeur)/.test(n)) {
    const lines =
      dossier.adverseParties.length > 0
        ? dossier.adverseParties
            .map(
              (a) =>
                `• **${a.name}** (${a.roleLabel})${a.insurerName ? `\n  Assureur : ${a.insurerName}` : ''}${a.counselName ? `\n  Avocat adverse : **${a.counselName}** — ${a.counselFirm || ''} (${a.counselBarreau || ''})` : ''}`
            )
            .join('\n')
        : '• Aucune partie adverse renseignée sur ce dossier.';
    return {
      mode: 'offline',
      text: `**Parties adverses & Confrères — ${dossier.code}** _(${dossier.title})_\n\n${lines}`,
      suggestedFollowUps: [
        `Rédige un courrier confrère sur ${dossier.code}`,
        `Quel est le prochain délai sur ${dossier.code} ?`,
      ],
    };
  }

  // B. Experts & sapiteurs
  if (/(expert|sapiteur|accedit)/.test(n)) {
    const lines =
      dossier.experts.length > 0
        ? dossier.experts
            .map((e) => `• **${e.name}** (${e.kind}) — ${e.firm} · _${e.specialty}_`)
            .join('\n')
        : '• Aucun expert judiciaire ou sapiteur n’est désigné sur ce dossier.';
    const nextAccedit = events.find((e) => e.kind === 'accedit_expertise' || e.kind === 'dire_a_expert');
    return {
      mode: 'offline',
      text: `**Experts & Sapiteurs — ${dossier.code}**\n\n${lines}${nextAccedit ? `\n\n• **Prochain jalon d’expertise** : ${nextAccedit.title} le **${nextAccedit.dueDate}** (${nextAccedit.location || ''})` : ''}`,
      suggestedFollowUps: [
        `Rédige un dire à l’expert sur ${dossier.code}`,
        `Quelles pièces manquent au RPVA sur ${dossier.code} ?`,
      ],
    };
  }

  // C. Numéro RG & Juridiction
  if (/(\brg\b|numero|tribunal|juridiction|cour\b|chambre|ou se plaide)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Juridiction & Références — ${dossier.code}**\n\n• **Tribunal / Cour** : **${dossier.jurisdiction}**\n• **Numéro de RG** : \`${dossier.rgNumber || 'Non encore attribué'}\`\n• **Stade actuel** : ${dossier.proceduralStage}\n• **Statut** : ${DOSSIER_STATUS_LABELS[dossier.status]}${events[0] ? `\n• **Prochaine échéance** : ${events[0].title} le **${events[0].dueDate}** (J+${events[0].daysRemaining})` : ''}`,
      suggestedFollowUps: [
        `Qui est l’avocat adverse sur ${dossier.code} ?`,
        `Quel est l’encours sur ${dossier.code} ?`,
      ],
    };
  }

  // D. Pièces & RPVA
  if (/(piece|pieces|bordereau|communique|manqu)/.test(n)) {
    const uncomm = pieces.filter((p) => !p.communicatedRPVA);
    const listLines =
      pieces.length > 0
        ? pieces
            .map(
              (p) =>
                `• **Pièce n°${p.number}** — ${p.title} · _${p.communicatedRPVA ? `Communiquée RPVA (${p.communicatedAt || ''})` : 'À COMMUNIQUER RPVA'}_${p.notes ? ` (${p.notes})` : ''}`
            )
            .join('\n')
        : '• Aucune pièce enregistrée au bordereau de ce dossier pour le moment.';
    return {
      mode: 'offline',
      text: `**Pièces & Bordereau RPVA — ${dossier.code}** (${pieces.length} pièce${pieces.length > 1 ? 's' : ''}, dont **${uncomm.length} à communiquer**)\n\n${listLines}`,
      metrics: [
        { label: 'Total pièces', value: String(pieces.length), tone: 'navy' },
        { label: 'À communiquer', value: String(uncomm.length), tone: uncomm.length > 0 ? 'amber' : 'green' },
      ],
    };
  }

  // E. Client, Assuré, Référence sinistre & Co-assurance
  if (/(co.?assur|aperiteur|quote.?part|repartition|adresse.*client|reference sinistre|ref.*sinistre|assure\b)/.test(n)) {
    const coLines =
      dossier.coInsurers.length > 0
        ? dossier.coInsurers
            .map(
              (c) =>
                `• **${c.insurerName}** : **${c.percentage}%**${c.isLeader ? ' _(Apériteur)_' : ''} — Réf. \`${c.claimReference || 'N/C'}\``
            )
            .join('\n')
        : '• Facturation directe à 100% au client principal (pas de pool co-assurance).';
    return {
      mode: 'offline',
      text: `**Client & Co-Assurance — ${dossier.code}**\n\n• **Client** : **${dossier.clientName}**\n• **Réf. Sinistre** : \`${dossier.clientReference || 'N/C'}\`\n• **Assuré** : ${dossier.insuredParty || 'Identique au client'}\n• **Adresse** : ${dossier.clientAddress}\n\n**Ventilation Co-assurance :**\n${coLines}`,
    };
  }

  // F. Binôme / Qui s'occupe du dossier ?
  if (/(qui s.?occupe|qui gere|qui traite|en charge|binome|associe|collaborateur|responsable)/.test(n)) {
    return {
      mode: 'offline',
      text: `**Binôme en charge — ${dossier.code}** _(${dossier.title})_\n\n• **Associé responsable** : **${lead?.name || 'N/C'}** (${lead?.hourlyRateHT || 0} €/h — ${lead?.barreau || ''})\n• **Collaborateur** : **${collab?.name || 'N/C'}** (${collab?.hourlyRateHT || 0} €/h — ${collab?.barreau || ''})\n• **Bureau pilote** : ${OFFICE_LABELS[dossier.office]}\n• **Stade** : ${dossier.proceduralStage}`,
      suggestedFollowUps: [
        `Quelle est la prochaine échéance sur ${dossier.code} ?`,
        `Quel est l’encours sur ${dossier.code} ?`,
      ],
    };
  }

  // G. Prochain délai / échéance sur ce dossier
  if (/(delai|echeance|audience|prochain|quand|prescription|calendrier)/.test(n)) {
    const evLines =
      events.length > 0
        ? events
            .map(
              (e) =>
                `• **J${e.daysRemaining >= 0 ? `+${e.daysRemaining}` : e.daysRemaining}** (${e.dueDate}${e.dueTime ? ` à ${e.dueTime}` : ''}) — **${e.title}** · ${e.location || ''}${e.legalBasis ? ` _(${e.legalBasis})_` : ''}`
            )
            .join('\n')
        : '• Aucune échéance active enregistrée sur ce dossier.';
    return {
      mode: 'offline',
      text: `**Prochaines échéances — ${dossier.code}**\n\n${evLines}`,
    };
  }

  // H. Finances, encours, heures, enjeu, factures, CARPA sur ce dossier
  if (/(encours|wip|factur|heures|combien|enjeu|montant|carpa|frais|debours|seuil)/.test(n)) {
    const invSummary =
      invoices.length > 0
        ? invoices
            .map(
              (i) =>
                `• **${i.invoiceNumber}** (${i.recipientName}) : ${formatEur(i.netPayableTTC)} TTC — _${i.status}_`
            )
            .join('\n')
        : '• Aucune facture encore émise sur ce dossier.';
    return {
      mode: 'offline',
      text: `**Situation financière — ${dossier.code}** _(${dossier.clientName})_\n\n• **Enjeu du litige** : **${formatEur(dossier.stakeHT)} HT**\n• **Heures totales pointées** : ${formatHours(fin.totalHours)} (dont **${formatHours(fin.unbilledHours)}** non facturées)\n• **Encours à facturer (WIP)** : **${formatEur(fin.unbilledTotalHT)} HT** (seuil : ${formatEur(dossier.billingThresholdHT)} ${fin.thresholdExceeded ? '— **SEUIL DÉPASSÉ**' : '— sous le seuil'})\n• **Solde CARPA du dossier** : **${formatEur(fin.carpaBalance)}**\n\n**Factures du dossier :**\n${invSummary}${carpa.length > 0 ? `\n\n**Mouvements CARPA :** ${carpa.map((c) => `${c.carpaReference} (${formatEur(c.amount)}, ${c.status})`).join(' · ')}` : ''}`,
      metrics: [
        { label: 'Enjeu HT', value: formatEur(dossier.stakeHT), tone: 'navy' },
        { label: 'Encours HT', value: formatEur(fin.unbilledTotalHT), tone: fin.thresholdExceeded ? 'amber' : 'green' },
        { label: 'Heures WIP', value: formatHours(fin.unbilledHours), tone: 'gold' },
      ],
    };
  }

  // I. Fiche synthétique complète du dossier
  return {
    mode: 'offline',
    text: `**Fiche complète — ${dossier.code}**\n${dossier.title}\n\n• **Client / Assuré** : **${dossier.clientName}**${dossier.insuredParty ? ` (Assuré : ${dossier.insuredParty})` : ''}\n• **Binôme DBM** : ${lead?.name || 'N/C'} & ${collab?.name || 'N/C'} (${OFFICE_LABELS[dossier.office]})\n• **Juridiction & RG** : ${dossier.jurisdiction} (${dossier.rgNumber || 'RG en cours'})\n• **Stade** : ${dossier.proceduralStage}\n• **Enjeu** : **${formatEur(dossier.stakeHT)}** · **Encours non facturé** : **${formatEur(fin.unbilledTotalHT)}** (${formatHours(fin.unbilledHours)})${events[0] ? `\n• **Prochain jalon** : ${events[0].title} le **${events[0].dueDate}** (J+${events[0].daysRemaining})` : ''}\n• **Synthèse** : ${dossier.summary}`,
    metrics: [
      { label: 'Enjeu HT', value: formatEur(dossier.stakeHT), tone: 'navy' },
      { label: 'Encours HT', value: formatEur(fin.unbilledTotalHT), tone: fin.thresholdExceeded ? 'amber' : 'green' },
      { label: 'Pièces', value: `${pieces.length} (${pieces.filter((p) => !p.communicatedRPVA).length} RPVA)`, tone: 'gold' },
    ],
    suggestedFollowUps: [
      `Qui est l’avocat adverse sur ${dossier.code} ?`,
      `Rédige une note de provisionnement sur ${dossier.code}`,
      `Pointe 1h30 rédaction dire sur ${dossier.code}`,
    ],
  };
}

export function runOfflineCopilot(params: {
  prompt: string;
  state: CabinetState;
  selectedDossierId: string | null;
  officeFilter: OfficeId | 'all';
  currentLawyerId: string;
}): CopilotResponsePayload {
  const { prompt, state, selectedDossierId, officeFilter, currentLawyerId } = params;
  const n = normalizeTextForMatch(prompt);
  const today = new Date().toISOString().slice(0, 10);

  // 1. Guide d'utilisation / "Comment faire pour..." (utilisateurs peu tech)
  const helpResp = buildAppHelpResponse(n);
  if (helpResp) return helpResp;

  // 2. Dictée multi-dossiers / pointage temps naturel
  const timeCards = parseMultiDossierTimeDictation(prompt, state, selectedDossierId, currentLawyerId);
  if (timeCards.length > 0) {
    const totalHours = roundCents(timeCards.reduce((s, c) => s + c.hours, 0));
    const totalHT = roundCents(timeCards.reduce((s, c) => s + c.estimatedHT, 0));
    return {
      mode: 'offline',
      text: `J’ai préparé **${timeCards.length} ligne${timeCards.length > 1 ? 's' : ''} de pointage** (${formatHours(totalHours)} · valorisation estimée **${formatEur(totalHT)} HT**).\n\nAucune écriture n’est enregistrée sans votre validation : vérifiez ou ajustez ci-dessous puis cliquez sur **Valider**.`,
      actionCards: timeCards,
      suggestedFollowUps: [
        'Quels dossiers dépassent le seuil de facturation ?',
        'Quels sont les délais critiques des 10 prochains jours ?',
      ],
    };
  }

  // 3. Calculateur de prescriptions & délais CPC (avec date ou question sur la durée légale)
  const parsedDate = parseFrenchDateFromText(prompt);
  const inferredRule = inferLegalRuleFromText(prompt);
  const asksDeadlineCalc =
    (parsedDate && inferredRule) ||
    (inferredRule &&
      /(combien de temps|quel est le delai|quelle est la prescription|calcule|calculer|jusqu.?a quand|expire|expiration|date limite|delai legal|delai pour faire appel|delai de prescription)/.test(
        n
      ));

  if (asksDeadlineCalc && inferredRule) {
    const rule = LEGAL_DEADLINE_RULES.find((r) => r.id === inferredRule)!;
    if (parsedDate) {
      const calc = calculateLegalDeadline(parsedDate, inferredRule);
      const daysRemaining = Math.round(
        (Date.parse(`${calc.effectiveExpirationDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
          86400000
      );
      return {
        mode: 'offline',
        text: `**Calcul de délai légal — ${rule.label}**\n\n• **Fondement** : ${rule.legalBasis}\n• **Point de départ** : \`${parsedDate}\`\n• **Échéance brute** : \`${calc.rawExpirationDate}\`\n• **Échéance retenue (avec art. 642 CPC)** : **${calc.effectiveExpirationDate}**${calc.prorogatedArt642 ? `\n• **Prorogation appliquée** : ${calc.prorogationReason}` : '\n• Aucune prorogation week-end / jour férié nécessaire.'}\n• **Jours restants** : **J${daysRemaining >= 0 ? `+${daysRemaining}` : daysRemaining}**\n\n_${rule.summary}_`,
        metrics: [
          { label: 'Échéance retenue', value: calc.effectiveExpirationDate, tone: daysRemaining <= 10 ? 'red' : 'navy' },
          { label: 'Art. 642 CPC', value: calc.prorogatedArt642 ? 'Prorogé' : 'Nominal', tone: calc.prorogatedArt642 ? 'amber' : 'green' },
        ],
      };
    }
    return {
      mode: 'offline',
      text: `**Règle applicable — ${rule.label}**\n\n• **Fondement juridique** : ${rule.legalBasis}\n• **Note pratique** : ${rule.summary}\n\n_Indiquez-moi une date de départ (ex : « Jugement signifié le 15/05/2026 ») pour que je calcule la date exacte avec prorogation art. 642 CPC._`,
    };
  }

  // 4. Contrôle de conflit d'intérêts déontologique RIN (ne pas confondre avec "qui est la partie adverse sur DBM-26-001 ?")
  const isConflictIntent =
    /(\bconflit\b|deontolog|\brin\b|peut.?on\s+(?:prendre|representer|defendre|assigner|attaquer|accepter)|est.?ce\s+qu.?on\s+peut\s+(?:prendre|representer|defendre|assigner)|puis.?je\s+(?:defendre|representer|prendre))/.test(
      n
    );
  if (isConflictIntent) {
    const roleSeeking = /(assigner|attaquer|contre)\s+/.test(n) ? 'adverse' : 'client';
    const candidate = prompt
      .replace(
        /.*(?:conflit(?:\s+d['’]int[eé]r[eê]ts?)?|deontolog\w*|\brin\b|verifier|prendre|representer|defendre|assigner|attaquer|contre|avec|sur|pour|nomm[eé]e?)\s+/i,
        ''
      )
      .replace(/\s+(?:nous\s+appelle|nous\s+contacte|comme\s+client|en\s+defense).*$/i, '')
      .replace(/[?!.]/g, '')
      .trim();
    const report = checkConflictOfInterest([candidate || prompt], state.dossiers, roleSeeking);
    const summaryLines = report.matches
      .slice(0, 5)
      .map(
        (m) =>
          `• **${m.dossierCode}** (${m.matchedEntity} — rôle : \`${m.roleInDossier}\`) : ${m.dossierTitle}`
      )
      .join('\n');

    return {
      mode: 'offline',
      text:
        report.matches.length > 0
          ? `**Contrôle déontologique RIN (${candidate || 'entité'}) — ${report.level === 'conflit_avere' ? 'ALERTE CONFLIT AVÉRÉ' : 'Point de vigilance'}**\n\n${report.recommendation}\n\n${summaryLines}`
          : `**Contrôle déontologique RIN (${candidate || 'entité'}) — Voie libre**\n\n${report.recommendation}`,
      metrics: [
        {
          label: 'Statut RIN',
          value:
            report.level === 'conflit_avere'
              ? 'Conflit avéré'
              : report.level === 'vigilance'
                ? 'Vigilance'
                : 'Libre',
          tone:
            report.level === 'conflit_avere'
              ? 'red'
              : report.level === 'vigilance'
                ? 'amber'
                : 'green',
        },
        { label: 'Dossiers recoupés', value: String(report.matches.length), tone: 'navy' },
      ],
    };
  }

  // 5. Rédaction de livrable juridique (verbe d'écriture explicite — jamais déclenché par "peux-tu me dire...")
  const hasDraftVerb =
    /\b(redige|rediger|ecris|ecrire|prepare|preparer|genere|generer|fais.?moi\s+(?:un|une|le|la)|projet\s+de|modele\s+de|trame\s+de|brouillon)\b/.test(
      n
    );
  const hasDraftType =
    /(note\s+(?:d[' ]|de\s+)?(?:provision|synthese|assureur)|dire\s+(?:a\s+l\s*)?expert|courrier|lettre|relance|mail|email|compte.?rendu|synthese)/.test(
      n
    );
  const asksRelanceDraft = /\brelance\b/.test(n) && /(prepare|redige|ecris|fais|mail|email|courrier|lettre|smabtp)/.test(n);

  if ((hasDraftVerb && hasDraftType) || asksRelanceDraft) {
    const docKind: CopilotDraftDocument['documentKind'] = /relance|impaye/.test(n)
      ? 'relance_impaye'
      : /dire\s+(?:a\s+l\s*)?expert|\bdire\b/.test(n) && !/me\s+dire/.test(n)
        ? 'dire_expert'
        : /courrier|confrere|rpva/.test(n)
          ? 'courrier_confrere'
          : /mail|email|point\s+d\s*etape/.test(n)
            ? 'email_client'
            : 'note_provisionnement';

    const dossier =
      findDossierFuzzy(prompt, state.dossiers, state) ||
      (docKind === 'relance_impaye'
        ? state.dossiers.find((d) =>
            state.invoices.some((i) => i.status === 'en_retard' && i.dossierId === d.id)
          )
        : undefined) ||
      state.dossiers.find((d) => d.id === selectedDossierId) ||
      state.dossiers[0];

    if (dossier) {
      const { draftDocument } = executeDeterministicTool(
        'draft_legal_document',
        { dossierCode: dossier.code, documentKind: docKind, focusPoints: prompt },
        state,
        { selectedDossierId, officeFilter, currentLawyerId }
      );
      return {
        mode: 'offline',
        text: `Voici le projet préparé pour le dossier **${dossier.code}** (${dossier.clientName}). Vous pouvez le copier ou le télécharger en **Word (.docx)**.`,
        draftDocument,
        suggestedFollowUps: [
          `Quel est l’encours non facturé sur ${dossier.code} ?`,
          `Quelles pièces manquent sur ${dossier.code} ?`,
        ],
      };
    }
  }

  // 6. Question ciblée sur un dossier précis (par code, client, assuré, lieu, thème, ou "ce dossier")
  const explicitlyNamedDossier = findDossierFuzzy(prompt, state.dossiers, state);
  const refersToCurrentDossier =
    Boolean(selectedDossierId) &&
    /\b(ce dossier|le dossier|sur ce dossier|ici|cet?te affaire)\b/.test(n);
  const targetDossier =
    explicitlyNamedDossier ||
    (refersToCurrentDossier
      ? state.dossiers.find((d) => d.id === selectedDossierId)
      : undefined);

  // Ne pas court-circuiter si l'utilisateur demande la liste des dossiers d'un bureau ou d'un avocat
  const asksMultiDossierList =
    /\b(quels\s+dossiers|liste\s+des\s+dossiers|tous\s+les\s+dossiers|nos\s+dossiers|dossiers\s+de\s+me|dossiers\s+d\s*|combien\s+de\s+dossiers|factures?\s+impay|qui\s+nous\s+doit)\b/.test(
      n
    );

  if (targetDossier && !asksMultiDossierList) {
    return answerSpecificDossierQuestion(targetDossier, n, state, today);
  }

  // 7. Factures impayées / en retard / qui nous doit de l'argent ?
  if (/(impaye|doit de l.?argent|factures?\s+(?:en\s+retard|non\s+payee|en\s+attente|payee|emise)|recouvrement|qui\s+n.?a\s+pas\s+paye|relancer)/.test(n)) {
    const overdue = state.invoices.filter((i) => i.status === 'en_retard');
    const paid = state.invoices.filter((i) => i.status === 'payee');
    const overdueTTC = roundCents(overdue.reduce((s, i) => s + i.netPayableTTC, 0));
    const paidTTC = roundCents(paid.reduce((s, i) => s + i.netPayableTTC, 0));

    const overdueLines =
      overdue.length > 0
        ? overdue
            .map(
              (i) =>
                `• **${i.invoiceNumber}** (${i.dossierCode}) — **${i.recipientName}** : **${formatEur(i.netPayableTTC)} TTC** (échéance dépassée depuis le ${i.dueDate})`
            )
            .join('\n')
        : '• Aucune facture en retard de paiement.';

    const paidLines = paid
      .slice(0, 4)
      .map(
        (i) =>
          `• **${i.invoiceNumber}** (${i.dossierCode}) — ${i.recipientName} : ${formatEur(i.netPayableTTC)} TTC _(réglée le ${i.paidDate || 'N/C'})_`
      )
      .join('\n');

    return {
      mode: 'offline',
      text: `**Suivi des factures & impayés DBM**\n\n**Factures en retard à relancer :**\n${overdueLines}\n\n**Dernières factures encaissées :**\n${paidLines}`,
      metrics: [
        { label: 'Impayés en retard', value: formatEur(overdueTTC), tone: overdue.length > 0 ? 'red' : 'green' },
        { label: 'Factures encaissées', value: formatEur(paidTTC), tone: 'green' },
      ],
      suggestedFollowUps:
        overdue.length > 0
          ? [`Prépare un mail de relance impayé pour ${overdue[0].dossierCode}`]
          : ['Quels dossiers dépassent le seuil de facturation ?'],
    };
  }

  // 8. Annuaire équipe, taux horaires, dossiers d'un avocat, coordonnées des 3 bureaux
  const mentionedLawyer = findLawyerInText(prompt, state.lawyers);
  const mentionedOffice = detectOfficeInText(prompt);

  if (
    mentionedOffice &&
    /(adresse|telephone|tel\b|numero|coordonnee|mail|email|barreau|ou\s+se\s+trouve\s+le\s+bureau|contact)/.test(
      n
    )
  ) {
    const info = OFFICE_DETAILS[mentionedOffice];
    return {
      mode: 'offline',
      text: `**Coordonnées du bureau DBM ${OFFICE_LABELS[mentionedOffice]}**\n\n• **Adresse** : ${info.address}\n• **Téléphone** : ${info.phone}\n• **Email** : ${info.email}\n• **Barreau** : ${info.barreau}`,
    };
  }

  if (
    mentionedLawyer &&
    !/(delai|echeance|audience|agenda|calendrier)/.test(n)
  ) {
    const lawyerDossiers = state.dossiers.filter(
      (d) => d.leadPartnerId === mentionedLawyer.id || d.collaboratorId === mentionedLawyer.id
    );
    const unbilledHours = roundCents(
      state.timeEntries
        .filter((t) => t.lawyerId === mentionedLawyer.id && t.billingStatus === 'a_facturer')
        .reduce((s, t) => s + t.hours, 0)
    );
    const dosLines = lawyerDossiers
      .map(
        (d) =>
          `• **${d.code}** — ${d.title} _(${d.clientName} · ${DOSSIER_STATUS_LABELS[d.status]})_`
      )
      .join('\n');

    return {
      mode: 'offline',
      text: `**${mentionedLawyer.name}** — ${mentionedLawyer.title}\n\n• **Bureau** : ${OFFICE_LABELS[mentionedLawyer.office]} (${mentionedLawyer.barreau})\n• **Taux horaire standard** : **${mentionedLawyer.hourlyRateHT} € HT/h**\n• **Email** : ${mentionedLawyer.email}\n• **Heures non facturées** : ${formatHours(unbilledHours)}\n\n**Dossiers suivis (${lawyerDossiers.length}) :**\n${dosLines || '• Aucun dossier actif assigné.'}`,
      metrics: [
        { label: 'Taux HT/h', value: `${mentionedLawyer.hourlyRateHT} €`, tone: 'navy' },
        { label: 'Dossiers', value: String(lawyerDossiers.length), tone: 'gold' },
        { label: 'Heures WIP', value: formatHours(unbilledHours), tone: 'green' },
      ],
    };
  }

  if (/(taux horaire|tarif|equipe|annuaire|liste des avocats|qui travaille|coordonnees des bureaux|nos bureaux|adresses des bureaux)/.test(n)) {
    const lawyers = state.lawyers
      .filter((l) => l.role !== 'direction_financiere')
      .filter((l) => (mentionedOffice ? l.office === mentionedOffice : true));
    const lines = lawyers
      .map(
        (l) =>
          `• **${l.name}** (${l.role === 'associe' ? 'Associé' : l.role === 'honoraire' ? 'Honoraire' : 'Collaborateur'} · ${OFFICE_LABELS[l.office]}) : **${l.hourlyRateHT} € HT/h**`
      )
      .join('\n');
    const officeLines = (Object.entries(OFFICE_DETAILS) as Array<[OfficeId, (typeof OFFICE_DETAILS)[OfficeId]]>)
      .map(([id, d]) => `• **${OFFICE_LABELS[id]}** : ${d.address} — Tél. ${d.phone}`)
      .join('\n');
    return {
      mode: 'offline',
      text: `**Équipe & Taux Horaires DBM Avocats**\n\n${lines}\n\n**Nos 3 implantations :**\n${officeLines}`,
    };
  }

  // 9. Pièces non communiquées au RPVA (vue globale)
  if (/(piece|pieces|bordereau)/.test(n)) {
    const uncomm = state.pieces.filter((p) => !p.communicatedRPVA);
    const lines = uncomm
      .map((p) => {
        const d = state.dossiers.find((dos) => dos.id === p.dossierId);
        return `• **${d?.code || p.dossierId}** — Pièce n°${p.number} : ${p.title}${p.notes ? ` _(${p.notes})_` : ''}`;
      })
      .join('\n');
    return {
      mode: 'offline',
      text: `**Pièces en attente de communication RPVA (${uncomm.length})**\n\n${lines || '• Toutes les pièces enregistrées sont communiquées au RPVA.'}`,
      metrics: [
        { label: 'Total pièces', value: String(state.pieces.length), tone: 'navy' },
        { label: 'À communiquer', value: String(uncomm.length), tone: uncomm.length > 0 ? 'amber' : 'green' },
      ],
    };
  }

  // 10. Liste des dossiers filtrés par bureau ou pôle métier
  const mentionedPractice = detectPracticeAreaInText(prompt);
  const asksDossierList =
    /(quels?\s+dossiers|liste.*dossiers|tous\s+les\s+dossiers|nos\s+dossiers|combien\s+de\s+dossiers|dossiers\s+(?:a|de|du|en|sur))/.test(
      n
    ) && !/(seuil|factur|encours|wip|impay|retard|depass)/.test(n);
  if (asksDossierList) {
    const list = state.dossiers.filter((d) => {
      if (mentionedOffice && d.office !== mentionedOffice) return false;
      if (mentionedPractice && d.practiceArea !== mentionedPractice) return false;
      return true;
    });
    const scopeLabel = mentionedOffice
      ? OFFICE_LABELS[mentionedOffice]
      : mentionedPractice
        ? PRACTICE_AREA_LABELS[mentionedPractice]
        : 'Tous bureaux';
    const lines = list
      .map((d) => {
        const lead = state.lawyers.find((l) => l.id === d.leadPartnerId);
        return `• **${d.code}** — ${d.title} _(${d.clientName} · ${lead?.shortName || ''} · Enjeu ${formatEur(d.stakeHT)})_`;
      })
      .join('\n');
    return {
      mode: 'offline',
      text: `**Portefeuille DBM — ${scopeLabel}** (${list.length} dossier${list.length > 1 ? 's' : ''})\n\n${lines || '• Aucun dossier trouvé pour ce filtre.'}`,
      metrics: [{ label: 'Dossiers trouvés', value: String(list.length), tone: 'navy' }],
    };
  }

  // 11. Délais critiques, audiences, RPVA & prescriptions (avec filtre avocat ou bureau si précisé)
  if (/(delai|echeance|audience|rpva|prescrip|urgent|semaine|demain|calendrier|agenda|priorite)/.test(n)) {
    const scopeOffice = mentionedOffice || officeFilter;
    const allUrgent = getUrgentEvents(state, scopeOffice, today).filter((e) =>
      mentionedLawyer ? e.assignedToId === mentionedLawyer.id : true
    );
    const horizonMatch = n.match(/(\d+)\s*(?:prochains?\s*)?jours?/);
    const horizon = horizonMatch ? parseInt(horizonMatch[1], 10) : undefined;
    const filteredUrgent = (
      horizon !== undefined ? allUrgent.filter((e) => e.daysRemaining <= horizon) : allUrgent
    ).slice(0, 8);

    const lines = filteredUrgent
      .map(
        (e) =>
          `• **J${e.daysRemaining >= 0 ? `+${e.daysRemaining}` : e.daysRemaining}** (${e.dueDate}${e.dueTime ? ` à ${e.dueTime}` : ''}) · **${e.dossierCode}** — ${e.title}${e.legalBasis ? ` _(${e.legalBasis})_` : ''}`
      )
      .join('\n');

    return {
      mode: 'offline',
      text: `**Échéances procédurales & prescriptions actives**${mentionedLawyer ? ` (${mentionedLawyer.name})` : ''}${mentionedOffice ? ` — ${OFFICE_LABELS[mentionedOffice]}` : ''} (${filteredUrgent.length} jalon${filteredUrgent.length > 1 ? 's' : ''}) :\n\n${lines || '• Aucune échéance active sur ce périmètre.'}`,
      metrics: [
        {
          label: 'Urgences ≤ 7 jours',
          value: String(filteredUrgent.filter((u) => u.daysRemaining <= 7).length),
          tone: filteredUrgent.some((u) => u.daysRemaining <= 7) ? 'red' : 'green',
        },
        { label: 'Total affiché', value: String(filteredUrgent.length), tone: 'navy' },
      ],
      suggestedFollowUps: [
        'Rédige une note de provisionnement sur DBM-26-001',
        'Quels dossiers dépassent le seuil de facturation ?',
      ],
    };
  }

  // 12. CARPA & Frais / Justificatifs manquants / Débours 0% TVA
  if (/(carpa|sequestre|justificatif|debours|frais|note de frais|\btva\b)/.test(n)) {
    const kpis = computeCabinetKPIs(state, officeFilter);
    const missing = state.expenses.filter((e) => !e.hasReceipt);
    const deboursTotal = roundCents(
      state.expenses
        .filter((e) => e.kind === 'debours_exonere_tva')
        .reduce((s, e) => s + e.amountHT, 0)
    );
    const carpaLines = state.carpaMovements
      .map(
        (c) =>
          `• **${c.carpaReference}** (${c.dossierCode}) : **${formatEur(c.amount)}** — _${c.status}_ (disponibilité : ${c.availabilityDate})`
      )
      .join('\n');

    return {
      mode: 'offline',
      text: `**Synthèse CARPA, Frais & Débours**\n\n• **Solde CARPA ségrégué (hors CA cabinet)** : **${formatEur(kpis.carpaSegregatedBalance)}**\n• **Total débours exonérés (0% TVA)** : **${formatEur(deboursTotal)}**\n• **Justificatifs de frais manquants** : **${missing.length}**${missing.length > 0 ? ` (${missing.map((m) => `${m.dossierCode} : ${m.label}`).join(' ; ')})` : ''}\n\n**Mouvements CARPA :**\n${carpaLines}`,
      metrics: [
        { label: 'Fonds CARPA', value: formatEur(kpis.carpaSegregatedBalance), tone: 'gold' },
        { label: 'Débours 0% TVA', value: formatEur(deboursTotal), tone: 'navy' },
        {
          label: 'Justificatifs manquants',
          value: String(missing.length),
          tone: missing.length > 0 ? 'amber' : 'green',
        },
      ],
    };
  }

  // 13. Facturation, Encours (WIP), Co-assurance & Rentabilité par bureau (avec limites de mots strictes !)
  if (
    /(\bfactur\w*|\bencours\b|\bwip\b|\bca\b|chiffre\s+d\s*affaires|\bseuil\b|co.?assur|rentabilit|bilan\s+financier|honoraires)/.test(
      n
    )
  ) {
    const kpis = computeCabinetKPIs(state, officeFilter);
    const offices = computeOfficeStats(state);
    const alerts = state.dossiers
      .map((d) => ({ d, fin: computeDossierFinancials(d, state) }))
      .filter((x) => x.fin.thresholdExceeded);

    const officeText = offices
      .map(
        (o) =>
          `• **${OFFICE_LABELS[o.office]}** : ${o.activeCount} dossiers · ${formatHours(o.hours)} · Encours **${formatEur(o.wipHT)}**`
      )
      .join('\n');
    const alertText = alerts
      .map(
        (a) =>
          `• **${a.d.code}** (${a.d.clientName}) : **${formatEur(a.fin.unbilledTotalHT)} HT** (seuil ${formatEur(a.d.billingThresholdHT)})${a.d.coInsurers.length >= 2 ? ' — _Co-assurance prête à ventiler_' : ''}`
      )
      .join('\n');

    return {
      mode: 'offline',
      text: `**Pilotage Financier DBM Avocats**\n\n${officeText}\n\n**Dossiers prêts à facturer (seuil dépassé) :**\n${alertText || '• Aucun dossier au-dessus du seuil.'}`,
      metrics: [
        { label: 'Encours à facturer', value: formatEur(kpis.totalWipHT), tone: 'navy' },
        { label: 'Heures WIP', value: formatHours(kpis.wipHours), tone: 'gold' },
        {
          label: 'Impayés en retard',
          value: formatEur(kpis.overdueTTC),
          tone: kpis.overdueCount > 0 ? 'red' : 'green',
        },
      ],
    };
  }

  // 14. Point du jour / Briefing général du cabinet (Bonjour, résumé, que faire aujourd'hui ?)
  const kpis = computeCabinetKPIs(state, officeFilter);
  const topUrgent = getUrgentEvents(state, officeFilter, today).slice(0, 3);
  const overdueCount = state.invoices.filter((i) => i.status === 'en_retard').length;
  const missingReceiptsCount = state.expenses.filter((e) => !e.hasReceipt).length;

  const urgentSummary = topUrgent
    .map((e) => `• **J+${e.daysRemaining}** (${e.dueDate}) · **${e.dossierCode}** — ${e.title}`)
    .join('\n');

  return {
    mode: 'offline',
    text: `**Point express du Cabinet DBM** (${kpis.activeDossiersCount} dossiers actifs sur Paris, La Rochelle & Marseille)\n\n**Prochaines urgences :**\n${urgentSummary}\n\n• **Encours prêt à facturer** : **${formatEur(kpis.totalWipHT)} HT** (${formatHours(kpis.wipHours)})\n• **Factures en retard** : **${overdueCount}** (${formatEur(kpis.overdueTTC)} TTC) · **Justificatifs frais manquants** : **${missingReceiptsCount}**\n\n_Posez-moi n’importe quelle question en langage simple : un numéro RG, l’avocat adverse d’un dossier, un calcul de prescription, une relance impayé ou une dictée d’heures._`,
    metrics: [
      { label: 'Dossiers actifs', value: String(kpis.activeDossiersCount), tone: 'navy' },
      { label: 'Encours WIP HT', value: formatEur(kpis.totalWipHT), tone: 'gold' },
      { label: 'Fonds CARPA', value: formatEur(kpis.carpaSegregatedBalance), tone: 'green' },
    ],
    suggestedFollowUps: [
      'Qui nous doit de l’argent ?',
      'Quels sont les délais critiques des 10 prochains jours ?',
      'Comment modifier les informations d’un dossier ?',
    ],
  };
}
