import {
  computeCabinetKPIs,
  computeDossierFinancials,
  computeOfficeStats,
  formatEur,
  formatHours,
  getUrgentEvents,
  roundCents,
} from '../src/domain/legalRules.ts';
import {
  DOSSIER_STATUS_LABELS,
  OFFICE_DETAILS,
  OFFICE_LABELS,
  PRACTICE_AREA_LABELS,
  TIME_CATEGORY_LABELS,
  type CabinetState,
  type Dossier,
  type OfficeId,
  type PracticeArea,
} from '../src/domain/types.ts';

export const MAX_CABINET_SNAPSHOT_CHARS = 90_000;

export interface CabinetSnapshotContext {
  activeTab: string;
  selectedDossierId: string | null;
  officeFilter: OfficeId | 'all';
  currentLawyerId: string;
}

const OFFICES: OfficeId[] = ['paris', 'larochelle', 'marseille'];
const PRACTICE_AREAS = Object.keys(PRACTICE_AREA_LABELS) as PracticeArea[];
const RECENT_TIME_WINDOWS = [150, 80, 40, 0] as const;

function cleanLine(text: string | undefined | null): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function computeCarpaBreakdown(movements: CabinetState['carpaMovements']) {
  let totalBalance = 0;
  let pendingBonneFin = 0;
  for (const m of movements) {
    if (m.direction === 'encaissement_tiers') {
      totalBalance += m.amount;
      if (m.status === 'en_delai_bonne_fin') {
        pendingBonneFin += m.amount;
      }
    } else {
      totalBalance -= m.amount;
    }
  }
  const roundedTotal = roundCents(totalBalance);
  const roundedPending = roundCents(pendingBonneFin);
  const availableNet = roundCents(roundedTotal - roundedPending);
  return {
    totalBalance: roundedTotal,
    pendingBonneFin: roundedPending,
    availableNet,
  };
}

export function buildCabinetSnapshot(
  state: CabinetState,
  ctx: CabinetSnapshotContext
): string {
  const today = new Date().toISOString().slice(0, 10);
  const lawyerMap = new Map(state.lawyers.map((l) => [l.id, l]));
  const dossierMap = new Map(state.dossiers.map((d) => [d.id, d]));

  const currentLawyer = lawyerMap.get(ctx.currentLawyerId);
  const activeDossier = ctx.selectedDossierId
    ? dossierMap.get(ctx.selectedDossierId) || null
    : null;

  const finByDossier = new Map(
    state.dossiers.map((d) => [d.id, computeDossierFinancials(d, state)])
  );

  // --- 1. EN-TETE & FILTRES ACTIFS ---
  const headerLines = [
    '# BASE TEMPS REEL CABINET DBM AVOCATS (Paris / La Rochelle / Marseille)',
    `date_jour=${today} | onglet_actif=${ctx.activeTab} | dossier_actif=${activeDossier ? `${activeDossier.code} (${activeDossier.id})` : 'aucun'} | filtre_bureau=${ctx.officeFilter} | utilisateur=${currentLawyer ? `${currentLawyer.name} (${currentLawyer.id})` : ctx.currentLawyerId}`,
    `bureaux: ${OFFICES.map((o) => `${OFFICE_LABELS[o]}: ${OFFICE_DETAILS[o].address}, tél ${OFFICE_DETAILS[o].phone}, ${OFFICE_DETAILS[o].email}`).join(' || ')}`,
  ];

  // --- 2. SYNTHESE FINANCIERE, WIP & CARPA ---
  const globalKPIs = computeCabinetKPIs(state, 'all');
  const globalCarpa = computeCarpaBreakdown(state.carpaMovements);
  const thresholdDossiers = state.dossiers.filter(
    (d) => finByDossier.get(d.id)?.thresholdExceeded
  );
  const deboursTotalHT = roundCents(
    state.expenses
      .filter((e) => e.kind === 'debours_exonere_tva')
      .reduce((s, e) => s + e.amountHT, 0)
  );
  const deboursUnbilledHT = roundCents(
    state.expenses
      .filter((e) => e.kind === 'debours_exonere_tva' && e.billingStatus === 'a_facturer')
      .reduce((s, e) => s + e.amountHT, 0)
  );
  const fraisRefacturablesHT = roundCents(
    state.expenses
      .filter((e) => e.kind === 'frais_refacturable_tva')
      .reduce((s, e) => s + e.amountHT, 0)
  );
  const missingReceipts = state.expenses.filter((e) => !e.hasReceipt);

  const officeStats = computeOfficeStats(state);
  const officeLines = officeStats.map((stat) => {
    const officeDossierIds = new Set(
      state.dossiers.filter((d) => d.office === stat.office).map((d) => d.id)
    );
    const officeKpis = computeCabinetKPIs(state, stat.office);
    const officeCarpa = computeCarpaBreakdown(
      state.carpaMovements.filter((c) => officeDossierIds.has(c.dossierId))
    );
    return `- ${OFFICE_LABELS[stat.office]} (${stat.office}): actifs=${stat.activeCount}, heures_tot=${formatHours(stat.hours)}, wip_non_facture_ht=${formatEur(officeKpis.totalWipHT)} (${formatHours(officeKpis.wipHours)}), ca_facture_ht=${formatEur(stat.billedHT)}, impayes_ttc=${formatEur(officeKpis.overdueTTC)} (${officeKpis.overdueCount} fact.), carpa_total=${formatEur(officeCarpa.totalBalance)} (dispo=${formatEur(officeCarpa.availableNet)})`;
  });

  const poleLines = PRACTICE_AREAS.map((area) => {
    const areaDossiers = state.dossiers.filter((d) => d.practiceArea === area);
    if (areaDossiers.length === 0) return null;
    const activeCount = areaDossiers.filter((d) => d.status !== 'cloture').length;
    const stakeHT = roundCents(
      areaDossiers
        .filter((d) => d.status !== 'cloture')
        .reduce((s, d) => s + d.stakeHT, 0)
    );
    const wipHT = roundCents(
      areaDossiers.reduce((s, d) => s + (finByDossier.get(d.id)?.unbilledTotalHT ?? 0), 0)
    );
    const billedHT = roundCents(
      areaDossiers.reduce((s, d) => s + (finByDossier.get(d.id)?.billedHT ?? 0), 0)
    );
    return `- ${PRACTICE_AREA_LABELS[area]} (${area}): total=${areaDossiers.length} (actifs=${activeCount}), enjeu=${formatEur(stakeHT)}, wip_ht=${formatEur(wipHT)}, facture_ht=${formatEur(billedHT)}`;
  }).filter((line): line is string => Boolean(line));

  const synthesisSection = [
    '## SYNTHESE FINANCIERE, WIP & CARPA',
    `GLOBAL: dossiers_total=${state.dossiers.length} (actifs=${globalKPIs.activeDossiersCount}) | enjeux_actifs_ht=${formatEur(globalKPIs.totalStakesHT)} | ca_facture_ht=${formatEur(globalKPIs.totalBilledHT)} | impayes_ttc=${formatEur(globalKPIs.overdueTTC)} (${globalKPIs.overdueCount} factures en retard)`,
    `WIP_NON_FACTURE: total_ht=${formatEur(globalKPIs.totalWipHT)} (honoraires_ht=${formatEur(globalKPIs.wipTimeHT)}, frais_ht=${formatEur(globalKPIs.wipExpensesHT)}, heures=${formatHours(globalKPIs.wipHours)}) | seuils_depasses=${thresholdDossiers.length} [${thresholdDossiers.map((d) => d.code).join(', ') || 'aucun'}]`,
    `CARPA_ET_FRAIS: carpa_total=${formatEur(globalCarpa.totalBalance)} (disponible=${formatEur(globalCarpa.availableNet)}, bonne_fin=${formatEur(globalCarpa.pendingBonneFin)}) | debours_0pct_tva=${formatEur(deboursTotalHT)} (a_facturer=${formatEur(deboursUnbilledHT)}) | frais_tva=${formatEur(fraisRefacturablesHT)} | frais_sans_justificatif=${missingReceipts.length}`,
    'PAR_BUREAU:',
    ...officeLines,
    'PAR_POLE:',
    ...poleLines,
  ].join('\n');

  // --- 3. AVOCATS & CHARGE ---
  const lawyerLines = state.lawyers.map((l) => {
    const ownedDossiers = state.dossiers.filter(
      (d) => d.leadPartnerId === l.id || d.collaboratorId === l.id
    );
    const entries = state.timeEntries.filter((t) => t.lawyerId === l.id);
    const totalHours = roundCents(entries.reduce((s, t) => s + t.hours, 0));
    const unbilled = entries.filter((t) => t.billingStatus === 'a_facturer');
    const wipHours = roundCents(unbilled.reduce((s, t) => s + t.hours, 0));
    const wipHT = roundCents(unbilled.reduce((s, t) => s + t.hours * t.hourlyRateHT, 0));
    return `- ${l.id} | ${l.name} | bureau=${OFFICE_LABELS[l.office]} (${l.barreau}) | role=${l.role} | taux_ht=${l.hourlyRateHT} EUR/h | dossiers=${ownedDossiers.length} (${ownedDossiers.map((d) => d.code).join(',') || 'aucun'}) | h_tot=${formatHours(totalHours)} | h_wip=${formatHours(wipHours)} | wip_ht=${formatEur(wipHT)}`;
  });

  const lawyersSection = ['## AVOCATS & CHARGE', ...lawyerLines].join('\n');

  // --- 4. PORTEFEUILLE DOSSIERS COMPLET (groupé par >Bureau) ---
  const urgentEvents = getUrgentEvents(state, 'all', today);
  const nextDeadlineByDossier = new Map<string, (typeof urgentEvents)[number]>();
  for (const ev of urgentEvents) {
    if (!nextDeadlineByDossier.has(ev.dossierId)) {
      nextDeadlineByDossier.set(ev.dossierId, ev);
    }
  }

  const overdueByDossier = new Map<string, number>();
  for (const inv of state.invoices) {
    if (inv.status === 'en_retard') {
      overdueByDossier.set(
        inv.dossierId,
        roundCents((overdueByDossier.get(inv.dossierId) ?? 0) + inv.netPayableTTC)
      );
    }
  }

  const formatDossierLine = (d: Dossier): string => {
    const fin = finByDossier.get(d.id)!;
    const lead = lawyerMap.get(d.leadPartnerId)?.shortName || d.leadPartnerId;
    const collab = lawyerMap.get(d.collaboratorId)?.shortName || d.collaboratorId;
    const overdueTTC = overdueByDossier.get(d.id) ?? 0;
    const nextEv = nextDeadlineByDossier.get(d.id);
    const coInsurersTxt =
      d.coInsurers.length > 0
        ? d.coInsurers
            .map((c) => `${c.insurerName} ${c.percentage}%${c.isLeader ? ' (apériteur)' : ''}`)
            .join(' + ')
        : 'aucune';
    const advTxt =
      d.adverseParties.length > 0
        ? d.adverseParties
            .map(
              (a) =>
                `${a.name}${a.counselName ? ` [avocat: ${a.counselName}${a.counselFirm ? ` (${a.counselFirm})` : ''}]` : ''}${a.insurerName ? ` [assureur: ${a.insurerName}]` : ''}`
            )
            .join(' ; ')
        : 'aucune';
    const expertsTxt =
      d.experts.length > 0
        ? d.experts.map((e) => `${e.name} (${e.kind}, ${e.specialty})`).join(' ; ')
        : 'aucun';

    return [
      `- ${d.code} | ${cleanLine(d.title)}`,
      `pole=${PRACTICE_AREA_LABELS[d.practiceArea]} | associe=${lead} | collab=${collab} | statut=${DOSSIER_STATUS_LABELS[d.status]}`,
      `client=${d.clientName}${d.clientReference ? ` (ref:${d.clientReference})` : ''} | assure=${d.insuredParty || 'N/A'} | co_assureurs=${coInsurersTxt}`,
      `adverses=${advTxt} | experts=${expertsTxt}`,
      `rg=${d.rgNumber || 'N/A'} | juridiction=${d.jurisdiction} | stade=${cleanLine(d.proceduralStage)}`,
      `enjeu=${formatEur(d.stakeHT)} | wip=${formatEur(fin.unbilledTotalHT)} (${formatHours(fin.unbilledHours)}) | seuil=${formatEur(d.billingThresholdHT)}${fin.thresholdExceeded ? ' [SEUIL_DEPASSE]' : ''} | facture_ht=${formatEur(fin.billedHT)} | impaye_ttc=${formatEur(overdueTTC)} | carpa=${formatEur(fin.carpaBalance)}`,
      `prochain_delai=${nextEv ? `${nextEv.dueDate} (J${nextEv.daysRemaining >= 0 ? `+${nextEv.daysRemaining}` : nextEv.daysRemaining}) ${cleanLine(nextEv.title)}` : 'aucun'}`,
    ].join(' || ');
  };

  const portfolioLines: string[] = ['## PORTEFEUILLE DOSSIERS COMPLET'];
  for (const office of OFFICES) {
    const officeDossiers = state.dossiers.filter((d) => d.office === office);
    portfolioLines.push(`>${OFFICE_LABELS[office]} (${office}) — ${officeDossiers.length} dossier(s)`);
    for (const d of officeDossiers) {
      portfolioLines.push(formatDossierLine(d));
    }
  }
  const portfolioSection = portfolioLines.join('\n');

  // --- 5. ECHEANCES, AUDIENCES & PRESCRIPTIONS ---
  const sortedEvents = [...state.events].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate)
  );
  const refMs = Date.parse(`${today}T00:00:00Z`);
  const eventLines = sortedEvents.map((ev) => {
    const dueMs = Date.parse(`${ev.dueDate}T00:00:00Z`);
    const days = Math.round((dueMs - refMs) / (1000 * 60 * 60 * 24));
    const jTag = `J${days >= 0 ? `+${days}` : days}`;
    const assignee = lawyerMap.get(ev.assignedToId)?.shortName || ev.assignedToId;
    return `- ${ev.dueDate}${ev.dueTime ? ` ${ev.dueTime}` : ''} (${jTag}) | ${ev.dossierCode} [${ev.office}] | ${ev.kind} | urgency=${ev.urgency} | statut=${ev.status} | ${cleanLine(ev.title)}${ev.legalBasis ? ` | base=${ev.legalBasis}` : ''} | avocat=${assignee}${ev.location ? ` | lieu=${cleanLine(ev.location)}` : ''}`;
  });
  const eventsSection = [
    '## ECHEANCES, AUDIENCES & PRESCRIPTIONS',
    ...eventLines,
  ].join('\n');

  // --- 6. FACTURES, IMPAYES & CARPA ---
  const invoiceLines = [...state.invoices]
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate))
    .map((inv) => {
      const flags = [
        inv.isCoInsuranceSplit ? `co_assur=${inv.sharePercentage}%` : '',
        inv.isCreditNote ? 'AVOIR' : '',
      ]
        .filter(Boolean)
        .join(',');
      return `- ${inv.invoiceNumber} | ${inv.dossierCode} [${inv.office}] | statut=${inv.status} | emise=${inv.issueDate} | echeance=${inv.dueDate} | destinataire=${inv.recipientName} | ht_taxable=${formatEur(inv.subtotalTaxableHT)} | debours_0pct=${formatEur(inv.deboursNoVAT)} | net_ttc=${formatEur(inv.netPayableTTC)}${flags ? ` | ${flags}` : ''}`;
    });

  const carpaLines = [...state.carpaMovements]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(
      (c) =>
        `- ${c.carpaReference} | ${c.dossierCode} | ${c.date} | ${c.direction} | montant=${formatEur(c.amount)} | statut=${c.status} | dispo=${c.availabilityDate} | contrepartie=${c.counterparty} | ${cleanLine(c.label)}`
    );

  const expenseLines = [...state.expenses]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(
      (e) =>
        `- ${e.dossierCode} | ${e.date} | ${e.kind === 'debours_exonere_tva' ? 'DEBOURS_0PCT_TVA' : 'FRAIS_TVA'} (${e.category}) | ${e.supplier} | ${cleanLine(e.label)} | ht=${formatEur(e.amountHT)} | ttc=${formatEur(e.totalTTC)} | justificatif=${e.hasReceipt ? 'OK' : 'MANQUANT'} | facturation=${e.billingStatus}`
    );

  const billingAndCarpaSection = [
    '## FACTURES, IMPAYES & CARPA',
    'FACTURES:',
    ...invoiceLines,
    'MOUVEMENTS_CARPA:',
    ...carpaLines,
    'FRAIS_ET_DEBOURS:',
    ...expenseLines,
  ].join('\n');

  // --- 7. DOSSIER ACTIF EN DETAIL ---
  let activeDossierSection =
    '## DOSSIER ACTIF EN DETAIL\nAucun dossier sélectionné dans l’interface.';
  if (activeDossier) {
    const dPieces = state.pieces
      .filter((p) => p.dossierId === activeDossier.id)
      .sort((a, b) => a.number - b.number);
    const commPieces = dPieces.filter((p) => p.communicatedRPVA);
    const pendingPieces = dPieces.filter((p) => !p.communicatedRPVA);

    const dTime = state.timeEntries
      .filter((t) => t.dossierId === activeDossier.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const dExpenses = state.expenses.filter((e) => e.dossierId === activeDossier.id);
    const dEvents = state.events
      .filter((e) => e.dossierId === activeDossier.id)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    activeDossierSection = [
      `## DOSSIER ACTIF EN DETAIL (${activeDossier.code})`,
      `titre=${cleanLine(activeDossier.title)} | ouverture=${activeDossier.openedAt} | sinistre=${activeDossier.incidentDate || 'N/A'} | adresse_client=${activeDossier.clientAddress}`,
      `resume: ${cleanLine(activeDossier.summary)}`,
      `historique_enjeu: ${activeDossier.stakeHistory.map((h) => `${h.date}: ${formatEur(h.amountHT)} (${cleanLine(h.note)})`).join(' ; ') || 'aucun'}`,
      `parties_adverses: ${activeDossier.adverseParties.map((a) => `${a.name} (${a.roleLabel}) | assureur=${a.insurerName || 'N/A'} | avocat=${a.counselName || 'N/A'} (${a.counselFirm || ''}, ${a.counselBarreau || ''})`).join(' || ') || 'aucune'}`,
      `pieces_total=${dPieces.length} (communiquees_rpva=${commPieces.length}, a_communiquer_rpva=${pendingPieces.length}):`,
      ...(dPieces.length > 0
        ? dPieces.map(
            (p) =>
              `  - Piece ${p.number} (${p.pieceDate}, ${p.origin}) [${p.communicatedRPVA ? `RPVA_COMMUNIQUE ${p.communicatedAt || ''}` : 'A_COMMUNIQUER_RPVA'}]: ${cleanLine(p.title)}${p.notes ? ` — Note: ${cleanLine(p.notes)}` : ''}`
          )
        : ['  - Aucune pièce enregistrée.']),
      `diligences_dossier (${dTime.length}):`,
      ...(dTime.length > 0
        ? dTime.map((t) => {
            const lw = lawyerMap.get(t.lawyerId)?.shortName || t.lawyerId;
            return `  - ${t.date} | ${lw} | ${TIME_CATEGORY_LABELS[t.category]} | ${formatHours(t.hours)} x ${t.hourlyRateHT}EUR (${t.billingStatus}) | ${cleanLine(t.description)}`;
          })
        : ['  - Aucune diligence enregistrée.']),
      `frais_dossier (${dExpenses.length}):`,
      ...(dExpenses.length > 0
        ? dExpenses.map(
            (e) =>
              `  - ${e.date} | ${e.kind} | ${e.supplier}: ${cleanLine(e.label)} | ${formatEur(e.amountHT)} HT | justif=${e.hasReceipt ? 'OK' : 'MANQUANT'} (${e.billingStatus})`
          )
        : ['  - Aucun frais enregistré.']),
      `notes_et_echeances_dossier (${dEvents.length}):`,
      ...(dEvents.length > 0
        ? dEvents.map(
            (ev) =>
              `  - ${ev.dueDate} (${ev.kind}, ${ev.status}, ${ev.urgency}): ${cleanLine(ev.title)}${ev.notes ? ` — ${cleanLine(ev.notes)}` : ''}`
          )
        : ['  - Aucune échéance enregistrée.']),
    ].join('\n');
  }

  // Note: also list all uncommunicated RPVA pieces across the cabinet when not already detailed
  const allUncommPieces = state.pieces.filter((p) => !p.communicatedRPVA);
  const piecesSummaryBlock = [
    '## PIECES EN ATTENTE DE COMMUNICATION RPVA (CABINET)',
    ...(allUncommPieces.length > 0
      ? allUncommPieces.map((p) => {
          const d = dossierMap.get(p.dossierId);
          return `- ${d?.code || p.dossierId} | Piece n°${p.number} (${p.pieceDate}, ${p.origin}): ${cleanLine(p.title)}${p.notes ? ` — ${cleanLine(p.notes)}` : ''}`;
        })
      : ['- Toutes les pièces enregistrées sont communiquées au RPVA.']),
  ].join('\n');

  const baseSections = [
    headerLines.join('\n'),
    synthesisSection,
    lawyersSection,
    portfolioSection,
    eventsSection,
    billingAndCarpaSection,
    piecesSummaryBlock,
    activeDossierSection,
  ].join('\n\n');

  // --- 8. DILIGENCES & POINTAGES RECENTS (fenêtre glissante 150 -> 80 -> 40 -> 0) ---
  const sortedTime = [...state.timeEntries].sort((a, b) =>
    `${b.date}:${b.createdAt}`.localeCompare(`${a.date}:${a.createdAt}`)
  );

  for (const limit of RECENT_TIME_WINDOWS) {
    const recentSlice = sortedTime.slice(0, limit);
    const timeSection =
      limit === 0
        ? '## DILIGENCES & POINTAGES RECENTS\n(Omission pour respecter la limite de taille du contexte ; utiliser les totaux par dossier ci-dessus.)'
        : [
            `## DILIGENCES & POINTAGES RECENTS (${recentSlice.length}/${sortedTime.length} dernières)`,
            ...recentSlice.map((t) => {
              const lw = lawyerMap.get(t.lawyerId)?.shortName || t.lawyerId;
              return `- ${t.date} | ${t.dossierCode} | ${lw} | ${t.category} | ${formatHours(t.hours)} x ${t.hourlyRateHT}EUR | ${t.billingStatus} | ${cleanLine(t.description)}`;
            }),
          ].join('\n');

    const fullSnapshot = `${baseSections}\n\n${timeSection}`;
    if (fullSnapshot.length <= MAX_CABINET_SNAPSHOT_CHARS) {
      return fullSnapshot;
    }
  }

  // Final safety cap if an extreme synthetic state still exceeds MAX_CABINET_SNAPSHOT_CHARS
  return baseSections.slice(0, MAX_CABINET_SNAPSHOT_CHARS);
}
