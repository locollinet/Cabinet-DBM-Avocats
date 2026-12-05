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
} from '../../domain/legalRules';
import {
  DOSSIER_STATUS_LABELS,
  OFFICE_LABELS,
  PRACTICE_AREA_LABELS,
  TIME_CATEGORY_LABELS,
  type CabinetState,
  type Dossier,
  type OfficeId,
  type TimeCategory,
} from '../../domain/types';
import type {
  CopilotActionCard,
  CopilotCardMetric,
  CopilotDraftDocument,
  CopilotResponsePayload,
  CopilotTimeActionCard,
} from './types';

function findDossierFuzzy(query: string, dossiers: Dossier[]): Dossier | undefined {
  const q = normalizeTextForMatch(query);
  if (!q) return undefined;
  return (
    dossiers.find((d) => normalizeTextForMatch(d.code) === q) ||
    dossiers.find((d) => normalizeTextForMatch(d.code).endsWith(q)) ||
    dossiers.find((d) => normalizeTextForMatch(d.code).includes(q)) ||
    dossiers.find((d) => normalizeTextForMatch(d.title).includes(q)) ||
    dossiers.find((d) => normalizeTextForMatch(d.clientName).includes(q)) ||
    dossiers.find((d) => normalizeTextForMatch(d.insuredParty || '').includes(q)) ||
    dossiers.find((d) =>
      d.adverseParties.some((a) => normalizeTextForMatch(a.name).includes(q))
    )
  );
}

function inferTimeCategory(text: string): TimeCategory {
  const n = normalizeTextForMatch(text);
  if (/(accedit|expertise|reunion|constat|miramas|pallice)/.test(n)) return 'expertise_accedit';
  if (/(conclusion|dire|redac|assignation|memoire|protocole|note)/.test(n)) return 'redaction_actes';
  if (/(audience|plaidoirie|pole social|refere|tribunal)/.test(n)) return 'audience_plaidoirie';
  if (/(client|assureur|point|appel|tel|visio|conference|axa|chubb)/.test(n)) return 'conseil_client';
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
    const office = (args.office as OfficeId | 'all') || ctx.officeFilter || 'all';
    const list = state.dossiers.filter((d) => {
      if (office !== 'all' && d.office !== office) return false;
      if (!query) return true;
      const nq = normalizeTextForMatch(query);
      const blob = normalizeTextForMatch(
        `${d.code} ${d.title} ${d.clientName} ${d.insuredParty || ''} ${d.rgNumber || ''} ${d.jurisdiction} ${d.summary} ${d.adverseParties.map((a) => a.name).join(' ')}`
      );
      return blob.includes(nq);
    });

    return {
      result: list.map((d) => {
        const fin = computeDossierFinancials(d, state);
        const lead = state.lawyers.find((l) => l.id === d.leadPartnerId);
        return {
          code: d.code,
          title: d.title,
          office: OFFICE_LABELS[d.office],
          practiceArea: PRACTICE_AREA_LABELS[d.practiceArea],
          status: DOSSIER_STATUS_LABELS[d.status],
          leadPartner: lead?.name,
          clientName: d.clientName,
          coInsurers: d.coInsurers.map((c) => `${c.insurerName} (${c.percentage}%)`),
          adverseParties: d.adverseParties.map((a) => a.name),
          experts: d.experts.map((e) => `${e.name} (${e.firm})`),
          stakeHT: d.stakeHT,
          unbilledHT: fin.unbilledTotalHT,
          unbilledHours: fin.unbilledHours,
          thresholdExceeded: fin.thresholdExceeded,
          jurisdiction: d.jurisdiction,
          rgNumber: d.rgNumber,
          proceduralStage: d.proceduralStage,
        };
      }),
    };
  }

  if (toolName === 'check_deadlines_and_prescriptions') {
    const startDate = args.startDate ? String(args.startDate) : undefined;
    const ruleId = args.ruleId ? (String(args.ruleId) as LegalRuleId) : undefined;
    let calculation = null;
    if (startDate && ruleId && LEGAL_DEADLINE_RULES.some((r) => r.id === ruleId)) {
      calculation = calculateLegalDeadline(startDate, ruleId);
    }
    const urgent = getUrgentEvents(state, ctx.officeFilter, today).filter((e) =>
      args.dossierCode
        ? normalizeTextForMatch(e.dossierCode).includes(normalizeTextForMatch(String(args.dossierCode)))
        : true
    );
    return {
      result: {
        calculation,
        urgentEvents: urgent.slice(0, 10).map((e) => ({
          dossierCode: e.dossierCode,
          kind: e.kind,
          title: e.title,
          dueDate: e.dueDate,
          daysRemaining: e.daysRemaining,
          urgency: e.urgency,
          legalBasis: e.legalBasis,
          location: e.location,
        })),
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
    const office = (args.office as OfficeId | 'all') || ctx.officeFilter || 'all';
    const kpis = computeCabinetKPIs(state, office);
    const officeBreakdown = computeOfficeStats(state);
    const thresholdAlerts = state.dossiers
      .filter((d) => office === 'all' || d.office === office)
      .map((d) => ({ dossier: d, fin: computeDossierFinancials(d, state) }))
      .filter((x) => x.fin.thresholdExceeded)
      .map((x) => ({
        code: x.dossier.code,
        title: x.dossier.title,
        unbilledHT: x.fin.unbilledTotalHT,
        thresholdHT: x.dossier.billingThresholdHT,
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
    const carpa = state.carpaMovements.filter((c) =>
      code ? normalizeTextForMatch(c.dossierCode).includes(normalizeTextForMatch(code)) : true
    );
    const missingReceipts = state.expenses.filter((e) => !e.hasReceipt);
    const deboursTotal = roundCents(
      state.expenses
        .filter((e) => e.kind === 'debours_exonere_tva')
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
        findDossierFuzzy(codeOrHint, state.dossiers) ||
        state.dossiers.find((d) => d.id === ctx.selectedDossierId) ||
        state.dossiers[0];
      if (!dossier) continue;

      const hours = Math.max(0.25, roundCents(Number(item.hours) || 1));
      const cat = (item.category as TimeCategory) || inferTimeCategory(String(item.description || ''));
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
    const dossier =
      findDossierFuzzy(code, state.dossiers) ||
      state.dossiers.find((d) => d.id === ctx.selectedDossierId) ||
      state.dossiers[0];
    const kind =
      (args.documentKind as CopilotDraftDocument['documentKind']) || 'note_provisionnement';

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
      nextEventTitle: nextEvent ? `${nextEvent.title} (${nextEvent.dueDate})` : dossier.proceduralStage,
      focusPoints: String(args.focusPoints || ''),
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
  }
): CopilotDraftDocument {
  const adverseList = dossier.adverseParties
    .map((a) => `- ${a.name} (${a.roleLabel})${a.counselFirm ? ` — Conseil : ${a.counselName} (${a.counselFirm})` : ''}`)
    .join('\n');
  const coInsurerText =
    dossier.coInsurers.length > 0
      ? dossier.coInsurers
          .map((c) => `${c.insurerName} (${c.percentage}%${c.isLeader ? ', Apériteur' : ''})`)
          .join(' / ')
      : dossier.clientName;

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
    documentKind: 'note_provisionnement',
    content: `CONFIDENTIEL — SECRET PROFESSIONNEL DE L’AVOCAT\nNOTE D’ACTUALISATION & DE PROVISIONNEMENT ASSUREUR\n\nRéférence DBM : ${dossier.code} | Réf. Sinistre : ${dossier.clientReference || 'N/C'}\nDestinataire : ${coInsurerText}\nBinôme en charge : ${ctx.leadName} & ${ctx.collabName}\nJuridiction : ${dossier.jurisdiction} (${dossier.rgNumber || 'RG en cours'})\n\n1. SYNTHÈSE EXÉCUTIVE DU SINISTRE\n${dossier.summary}\n\n2. EXPOSITION FINANCIÈRE & RECOMMANDATION DE RÉSERVE\n- Enjeu réclamé / évalué : ${formatEur(dossier.stakeHT)}\n- Niveau d’exposition estimé en défense : sous réserve des conclusions du rapport d’expertise en cours, il est recommandé de maintenir une provision technique adaptée au périmètre de garantie et aux appels en garantie engagés contre :\n${adverseList || '- Tiers responsables identifiés'}\n\n3. ÉTAT DE LA PROCÉDURE & PROCHAINE ÉCHÉANCE\n- Stade actuel : ${dossier.proceduralStage}\n- Prochain jalon critique : ${ctx.nextEventTitle}\n- Encours honoraires/frais non encore facturé sur le dossier : ${formatEur(ctx.unbilledHT)}\n${ctx.focusPoints ? `\n4. POINTS PARTICULIERS\n${ctx.focusPoints}\n` : ''}\nNous restons à votre entière disposition pour toute conférence de sinistre.\n\n${ctx.leadName} — Associé, Cabinet DBM Avocats.`,
  };
}

// Parseur intelligent en français pour dictée multi-dossiers & requêtes déterministes
function parseMultiDossierTimeDictation(
  prompt: string,
  state: CabinetState,
  selectedDossierId: string | null,
  currentLawyerId: string
): CopilotTimeActionCard[] {
  // Split sur "et", ";", "," lorsque plusieurs durées apparaissent
  const durationRegex = /(\d+(?:[.,]\d+)?\s*h(?:\s*\d{1,2})?|\d+\s*(?:min|mn))\b/gi;
  const matches = [...prompt.matchAll(durationRegex)];
  if (matches.length === 0) return [];

  // Vérifier que l'intention est bien de pointer / enregistrer / noter du temps
  const nPrompt = normalizeTextForMatch(prompt);
  if (!/(point|enregistr|not|saisi|ajout|factur|diligence|heure|min|h)/.test(nPrompt)) {
    return [];
  }

  const today = new Date().toISOString().slice(0, 10);
  const lawyer = state.lawyers.find((l) => l.id === currentLawyerId);
  const cards: CopilotTimeActionCard[] = [];

  // Segmenter autour des clauses
  const segments = prompt.split(/\s*(?:\bet\b|;|,)\s*/i).filter((s) => s.trim().length > 0);
  const targetSegments = segments.some((s) => durationRegex.test(s)) ? segments : [prompt];
  durationRegex.lastIndex = 0;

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

    // Chercher un code DBM-26-XXX ou numéro court (001, 004...) ou nom client/secteur
    const codeMatch = seg.match(/(?:DBM[-\s]?26[-\s]?)(\d{3})\b/i) || seg.match(/\b(00[1-9]|0[1-9]\d)\b/);
    let dossier: Dossier | undefined;
    if (codeMatch) {
      const suffix = codeMatch[1];
      dossier = state.dossiers.find((d) => d.code.endsWith(suffix));
    }
    if (!dossier) {
      // Essayer fuzzy sur les mots du segment
      const words = seg.replace(durationRegex, ' ').trim();
      dossier = findDossierFuzzy(words, state.dossiers);
    }
    if (!dossier && selectedDossierId) {
      dossier = state.dossiers.find((d) => d.id === selectedDossierId);
    }
    if (!dossier) {
      dossier = state.dossiers[0];
    }
    if (!dossier) continue;

    const category = inferTimeCategory(seg);
    const rate =
      dossier.hourlyRateOverride ||
      (lawyer && lawyer.hourlyRateHT > 0 ? lawyer.hourlyRateHT : undefined) ||
      state.lawyers.find((l) => l.id === dossier.leadPartnerId)?.hourlyRateHT ||
      390;

    const cleanedDesc = seg
      .replace(/^\s*(?:pointe|enregistre|note|ajoute|saisis)\s+/i, '')
      .replace(durationRegex, '')
      .replace(/\b(?:sur|dans|pour)\s+(?:le\s+dossier\s+)?(?:DBM[-\s]?26[-\s]?\d{3}|\d{3})\b/gi, '')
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

  // 1. Dictée multi-dossiers / pointage temps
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

  // 2. Contrôle de conflit d'intérêts déontologique
  if (/(conflit|deontolog|rin|verifier si.*client|partie adverse)/.test(n)) {
    const candidate = prompt
      .replace(/.*(?:conflit|interet|interets|verifier|contre|avec|sur|pour)\s+/i, '')
      .replace(/[?!.]/g, '')
      .trim();
    const report = checkConflictOfInterest([candidate || prompt], state.dossiers, 'client');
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
          ? `**Contrôle déontologique RIN — ${report.level === 'conflit_avere' ? 'ALERTE CONFLIT AVÉRÉ' : 'Point de vigilance'}**\n\n${report.recommendation}\n\n${summaryLines}`
          : `**Contrôle déontologique RIN — Aucun recoupement**\n\n${report.recommendation}`,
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

  // 3. Rédaction de livrable juridique (Note de provisionnement, Dire, Courrier)
  if (/(redig|gener|project|projet|dire|note.*assureur|note.*provision|courrier|synthese)/.test(n)) {
    const codeMatch = prompt.match(/DBM[-\s]?26[-\s]?(\d{3})/i);
    const dossier =
      (codeMatch && state.dossiers.find((d) => d.code.endsWith(codeMatch[1]))) ||
      findDossierFuzzy(prompt, state.dossiers) ||
      state.dossiers.find((d) => d.id === selectedDossierId) ||
      state.dossiers[0];

    if (dossier) {
      const docKind = /dire/.test(n)
        ? 'dire_expert'
        : /courrier|confrere|rpva/.test(n)
          ? 'courrier_confrere'
          : 'note_provisionnement';
      const { draftDocument } = executeDeterministicTool(
        'draft_legal_document',
        { dossierCode: dossier.code, documentKind: docKind, focusPoints: prompt },
        state,
        { selectedDossierId, officeFilter, currentLawyerId }
      );
      return {
        mode: 'offline',
        text: `Voici le projet structuré pour le dossier **${dossier.code}** (${dossier.clientName}). Vous pouvez le copier ou l’exporter directement en **Word (.docx)** aux couleurs DBM.`,
        draftDocument,
        suggestedFollowUps: [
          `Quel est l’encours non facturé sur ${dossier.code} ?`,
          `Quelles pièces manquent sur ${dossier.code} ?`,
        ],
      };
    }
  }

  // 4. Délais critiques, audiences, RPVA & prescriptions
  if (/(delai|echeance|audience|rpva|prescrip|urgent|semaine|demain|calendrier)/.test(n)) {
    const urgent = getUrgentEvents(state, officeFilter, today).slice(0, 6);
    const lines = urgent
      .map(
        (e) =>
          `• **J${e.daysRemaining >= 0 ? `+${e.daysRemaining}` : e.daysRemaining}** (${e.dueDate}) · **${e.dossierCode}** — ${e.title}${e.legalBasis ? ` _(${e.legalBasis})_` : ''}`
      )
      .join('\n');

    return {
      mode: 'offline',
      text: `**Échéances procédurales & prescriptions actives** (${urgent.length} jalons prioritaires) :\n\n${lines}`,
      metrics: [
        {
          label: 'Urgences ≤ 7 jours',
          value: String(urgent.filter((u) => u.daysRemaining <= 7).length),
          tone: 'red',
        },
        { label: 'Total à traiter', value: String(urgent.length), tone: 'navy' },
      ],
      suggestedFollowUps: [
        'Rédige une note de provisionnement sur DBM-26-001',
        'Quel est l’état de la facturation et des encours ?',
      ],
    };
  }

  // 5. CARPA & Frais / Justificatifs manquants
  if (/(carpa|sequestre|justificatif|debours|frais)/.test(n)) {
    const kpis = computeCabinetKPIs(state, officeFilter);
    const missing = state.expenses.filter((e) => !e.hasReceipt);
    const carpaLines = state.carpaMovements
      .map((c) => `• **${c.carpaReference}** (${c.dossierCode}) : ${formatEur(c.amount)} — _${c.status}_`)
      .join('\n');

    return {
      mode: 'offline',
      text: `**Synthèse CARPA & Frais**\n\n• **Solde CARPA ségrégué (hors CA cabinet)** : **${formatEur(kpis.carpaSegregatedBalance)}**\n• **Justificatifs de frais manquants** : **${missing.length}** (${missing.map((m) => `${m.dossierCode} : ${m.label}`).join(' ; ')})\n\n${carpaLines}`,
      metrics: [
        { label: 'Fonds CARPA', value: formatEur(kpis.carpaSegregatedBalance), tone: 'gold' },
        { label: 'Justificatifs manquants', value: String(missing.length), tone: missing.length > 0 ? 'amber' : 'green' },
      ],
    };
  }

  // 6. Facturation, Encours (WIP), Co-assurance & Rentabilité par bureau
  if (/(factur|encours|wip|ca|chiffre|seuil|retar|bureaux|paris|rochelle|marseille|co.?assur)/.test(n)) {
    const kpis = computeCabinetKPIs(state, officeFilter);
    const offices = computeOfficeStats(state);
    const alerts = state.dossiers
      .map((d) => ({ d, fin: computeDossierFinancials(d, state) }))
      .filter((x) => x.fin.thresholdExceeded);

    const officeText = offices
      .map((o) => `• **${OFFICE_LABELS[o.office]}** : ${o.activeCount} dossiers · ${formatHours(o.hours)} · Encours ${formatEur(o.wipHT)}`)
      .join('\n');
    const alertText = alerts
      .map((a) => `• **${a.d.code}** (${a.d.clientName}) : **${formatEur(a.fin.unbilledTotalHT)} HT** (seuil ${formatEur(a.d.billingThresholdHT)})${a.d.coInsurers.length >= 2 ? ' — _Co-assurance prête à ventiler_' : ''}`)
      .join('\n');

    return {
      mode: 'offline',
      text: `**Pilotage Financier DBM Avocats**\n\n${officeText}\n\n**Dossiers prêts à facturer (seuil dépassé) :**\n${alertText || '• Aucun dossier au-dessus du seuil.'}`,
      metrics: [
        { label: 'Encours à facturer', value: formatEur(kpis.totalWipHT), tone: 'navy' },
        { label: 'Heures WIP', value: formatHours(kpis.wipHours), tone: 'gold' },
        { label: 'Impayés en retard', value: formatEur(kpis.overdueTTC), tone: kpis.overdueCount > 0 ? 'red' : 'green' },
      ],
    };
  }

  // 7. Synthèse générique / Dossier ciblé
  const targetDossier =
    findDossierFuzzy(prompt, state.dossiers) ||
    (selectedDossierId ? state.dossiers.find((d) => d.id === selectedDossierId) : undefined);

  if (targetDossier) {
    const fin = computeDossierFinancials(targetDossier, state);
    return {
      mode: 'offline',
      text: `**Fiche express — ${targetDossier.code}**\n${targetDossier.title}\n\n• **Client** : ${targetDossier.clientName}\n• **Juridiction** : ${targetDossier.jurisdiction} (${targetDossier.rgNumber || 'RG en cours'})\n• **Enjeu** : **${formatEur(targetDossier.stakeHT)}** · **Encours non facturé** : **${formatEur(fin.unbilledTotalHT)}** (${formatHours(fin.unbilledHours)})\n• **Stade** : ${targetDossier.proceduralStage}`,
      metrics: [
        { label: 'Enjeu dossier', value: formatEur(targetDossier.stakeHT), tone: 'navy' },
        { label: 'Encours HT', value: formatEur(fin.unbilledTotalHT), tone: fin.thresholdExceeded ? 'amber' : 'green' },
      ],
      suggestedFollowUps: [
        `Rédige une note de provisionnement sur ${targetDossier.code}`,
        `Pointe 1h30 rédaction dire sur ${targetDossier.code}`,
      ],
    };
  }

  const kpis = computeCabinetKPIs(state, officeFilter);
  return {
    mode: 'offline',
    text: `Bonjour. Je suis **DBM Copilot**, votre assistant juridique et financier connecté aux **${kpis.activeDossiersCount} dossiers actifs** (Paris, La Rochelle, Marseille).\n\nVous pouvez me demander :\n• **Dicter un pointage multi-dossiers** : _« Pointe 2h dire sur DBM-26-001 et 1h30 assignation sur DBM-26-004 »_\n• **Contrôler un conflit RIN** : _« Vérifie un conflit d’intérêts sur SNCF Réseau »_\n• **Rédiger un projet Word** : _« Rédige une note de provisionnement assureur pour DBM-26-001 »_\n• **Auditer délais, CARPA ou encours** : _« Quelles sont les échéances critiques ? »_`,
    metrics: [
      { label: 'Dossiers actifs', value: String(kpis.activeDossiersCount), tone: 'navy' },
      { label: 'Encours WIP HT', value: formatEur(kpis.totalWipHT), tone: 'gold' },
      { label: 'Fonds CARPA', value: formatEur(kpis.carpaSegregatedBalance), tone: 'green' },
    ],
  };
}
