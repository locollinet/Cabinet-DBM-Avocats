import type {
  CabinetState,
  CoInsurerShare,
  Dossier,
  ExpenseItem,
  Invoice,
  InvoiceLine,
  OfficeId,
  ProceduralEvent,
  TimeEntry,
} from './types.ts';

export const STANDARD_VAT_RATE = 0.2;
export const KM_RATE_EUR = 0.95;

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatEur(value: number): string {
  return value.toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ' €';
}

export function formatHours(hours: number): string {
  const whole = Math.floor(hours);
  const mins = Math.round((hours - whole) * 60);
  if (mins === 60) return `${whole + 1}h00`;
  return `${whole}h${String(mins).padStart(2, '0')}`;
}

export function normalizeTextForMatch(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// 1. CALCULATEUR DE DÉLAIS & PRESCRIPTIONS (Art. 642 CPC + Règles Spéciales)
// ============================================================================

export type LegalRuleId =
  | 'transport_l133_6'
  | 'assurance_l114_1'
  | 'rc_droit_commun_2224'
  | 'decennale_1792'
  | 'appel_fond_538'
  | 'appel_refere_490'
  | 'conclusions_appelant_908'
  | 'conclusions_intime_909'
  | 'fie_l431_2';

export interface LegalDeadlineRule {
  id: LegalRuleId;
  label: string;
  legalBasis: string;
  summary: string;
  months?: number;
  years?: number;
  days?: number;
}

export const LEGAL_DEADLINE_RULES: LegalDeadlineRule[] = [
  {
    id: 'transport_l133_6',
    label: 'Action transport (ferroviaire / routier)',
    legalBasis: 'Art. L.133-6 Code de commerce',
    summary: 'Prescription annale (1 an) à compter de la livraison ou du jour où la remise aurait dû être effectuée.',
    years: 1,
  },
  {
    id: 'assurance_l114_1',
    label: 'Action dérivant du contrat d’assurance',
    legalBasis: 'Art. L.114-1 Code des assurances',
    summary: 'Prescription biennale (2 ans) à compter de l’événement qui y donne naissance (attention aux causes d’interruption art. L.114-2).',
    years: 2,
  },
  {
    id: 'fie_l431_2',
    label: 'Faute inexcusable de l’employeur (FIE)',
    legalBasis: 'Art. L.431-2 Code de la sécurité sociale',
    summary: 'Prescription de 2 ans à compter de l’accident ou de la cessation du paiement des indemnités journalières.',
    years: 2,
  },
  {
    id: 'rc_droit_commun_2224',
    label: 'Responsabilité civile & commerciale',
    legalBasis: 'Art. 2224 Code civil',
    summary: 'Prescription quinquennale (5 ans) à compter de la connaissance des faits permettant d’exercer l’action.',
    years: 5,
  },
  {
    id: 'decennale_1792',
    label: 'Garantie décennale construction / génie civil',
    legalBasis: 'Art. 1792-4-1 Code civil',
    summary: 'Délai de forclusion de 10 ans à compter de la réception des travaux.',
    years: 10,
  },
  {
    id: 'appel_fond_538',
    label: 'Déclaration d’appel (jugement au fond)',
    legalBasis: 'Art. 538 Code de procédure civile',
    summary: 'Délai de 1 mois à compter de la signification du jugement.',
    months: 1,
  },
  {
    id: 'appel_refere_490',
    label: 'Appel d’une ordonnance de référé',
    legalBasis: 'Art. 490 Code de procédure civile',
    summary: 'Délai court de 15 jours à compter de la signification de l’ordonnance.',
    days: 15,
  },
  {
    id: 'conclusions_appelant_908',
    label: 'Conclusions de l’appelant (RPVA)',
    legalBasis: 'Art. 908 Code de procédure civile',
    summary: 'À peine de caducité de la déclaration d’appel, remise au greffe dans les 3 mois de la DA.',
    months: 3,
  },
  {
    id: 'conclusions_intime_909',
    label: 'Conclusions de l’intimé (RPVA)',
    legalBasis: 'Art. 909 Code de procédure civile',
    summary: 'À peine d’irrecevabilité, remise au greffe dans les 3 mois de la notification des conclusions de l’appelant.',
    months: 3,
  },
];

function computeEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function toIsoDateUTC(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isFrenchHolidayOrWeekend(isoDate: string): { isNonWorking: boolean; reason?: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  if (dow === 6) return { isNonWorking: true, reason: 'Samedi' };
  if (dow === 0) return { isNonWorking: true, reason: 'Dimanche' };

  const mmdd = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const fixedHolidays: Record<string, string> = {
    '01-01': 'Jour de l’An',
    '05-01': 'Fête du Travail',
    '05-08': 'Victoire 1945',
    '07-14': 'Fête nationale',
    '08-15': 'Assomption',
    '11-01': 'Toussaint',
    '11-11': 'Armistice 1918',
    '12-25': 'Noël',
  };
  if (fixedHolidays[mmdd]) {
    return { isNonWorking: true, reason: fixedHolidays[mmdd] };
  }

  const easter = computeEasterSunday(y);
  const addDays = (base: Date, delta: number) => {
    const c = new Date(base.getTime());
    c.setUTCDate(c.getUTCDate() + delta);
    return toIsoDateUTC(c);
  };
  if (isoDate === addDays(easter, 1)) return { isNonWorking: true, reason: 'Lundi de Pâques' };
  if (isoDate === addDays(easter, 39)) return { isNonWorking: true, reason: 'Ascension' };
  if (isoDate === addDays(easter, 50)) return { isNonWorking: true, reason: 'Lundi de Pentecôte' };

  return { isNonWorking: false };
}

export interface DeadlineCalculationResult {
  rule: LegalDeadlineRule;
  startDate: string;
  rawExpirationDate: string;
  effectiveExpirationDate: string;
  prorogatedArt642: boolean;
  prorogationReason?: string;
}

export function calculateLegalDeadline(
  startDateIso: string,
  ruleId: LegalRuleId
): DeadlineCalculationResult {
  const rule = LEGAL_DEADLINE_RULES.find((r) => r.id === ruleId);
  if (!rule) {
    throw new Error(`Règle de délai inconnue : ${ruleId}`);
  }
  const [y, m, d] = startDateIso.split('-').map(Number);
  if (!y || !m || !d) {
    throw new Error(`Date invalide : ${startDateIso}`);
  }

  const target = new Date(Date.UTC(y, m - 1, d));
  if (rule.years) {
    const origMonth = target.getUTCMonth();
    target.setUTCFullYear(target.getUTCFullYear() + rule.years);
    // Gestion 29 février -> 28 février en année non bissextile
    if (target.getUTCMonth() !== origMonth) {
      target.setUTCDate(0);
    }
  } else if (rule.months) {
    const origDay = target.getUTCDate();
    const destMonth = target.getUTCMonth() + rule.months;
    target.setUTCDate(1);
    target.setUTCMonth(destMonth);
    const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(origDay, maxDay));
  } else if (rule.days) {
    target.setUTCDate(target.getUTCDate() + rule.days);
  }

  const rawIso = toIsoDateUTC(target);
  const reasons: string[] = [];
  let cursor = new Date(target.getTime());
  let currentIso = rawIso;

  for (let guard = 0; guard < 10; guard++) {
    const check = isFrenchHolidayOrWeekend(currentIso);
    if (!check.isNonWorking) break;
    if (check.reason && !reasons.includes(check.reason)) reasons.push(check.reason);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    currentIso = toIsoDateUTC(cursor);
  }

  return {
    rule,
    startDate: startDateIso,
    rawExpirationDate: rawIso,
    effectiveExpirationDate: currentIso,
    prorogatedArt642: currentIso !== rawIso,
    prorogationReason: reasons.length > 0 ? `Art. 642 CPC (${reasons.join(' / ')})` : undefined,
  };
}

// ============================================================================
// 2. CONTRÔLE DÉONTOLOGIQUE DE CONFLIT D'INTÉRÊTS (RIN)
// ============================================================================

export interface ConflictMatch {
  dossierId: string;
  dossierCode: string;
  dossierTitle: string;
  dossierStatus: string;
  matchedEntity: string;
  roleInDossier: 'client' | 'assure' | 'co_assureur' | 'partie_adverse' | 'confrere_adverse';
  severity: 'conflit_avere' | 'vigilance';
}

export interface ConflictCheckReport {
  query: string;
  level: 'aucun' | 'vigilance' | 'conflit_avere';
  matches: ConflictMatch[];
  recommendation: string;
}

const GENERIC_LEGAL_TOKENS = new Set([
  'sa',
  'sas',
  'sarl',
  'sci',
  'snc',
  'group',
  'groupe',
  'france',
  'international',
  'assurance',
  'assurances',
  'mutuelle',
  'transport',
  'transports',
  'logistique',
  'cabinet',
  'avocats',
  'selarl',
  'societe',
]);

function significantTokens(raw: string): string[] {
  return normalizeTextForMatch(raw)
    .split(' ')
    .filter((t) => t.length >= 3 && !GENERIC_LEGAL_TOKENS.has(t));
}

function entitiesOverlap(query: string, candidate?: string): boolean {
  if (!candidate) return false;
  const nq = normalizeTextForMatch(query);
  const nc = normalizeTextForMatch(candidate);
  if (!nq || !nc || nq.length < 3) return false;
  if (nc.includes(nq) || nq.includes(nc)) return true;
  const qTokens = significantTokens(query);
  const cTokens = significantTokens(candidate);
  if (qTokens.length === 0 || cTokens.length === 0) return false;
  const common = qTokens.filter((t) => cTokens.some((ct) => ct === t || ct.startsWith(t) || t.startsWith(ct)));
  return common.length >= Math.min(2, qTokens.length);
}

export function checkConflictOfInterest(
  queries: string[],
  dossiers: Dossier[],
  roleSeeking: 'client' | 'adverse' = 'client'
): ConflictCheckReport {
  const cleanQueries = queries.map((q) => q.trim()).filter((q) => q.length >= 3);
  const matches: ConflictMatch[] = [];
  const seen = new Set<string>();

  for (const query of cleanQueries) {
    for (const d of dossiers) {
      const pushMatch = (
        entity: string | undefined,
        roleInDossier: ConflictMatch['roleInDossier'],
        severity: ConflictMatch['severity']
      ) => {
        if (!entity || !entitiesOverlap(query, entity)) return;
        const key = `${d.id}:${roleInDossier}:${entity}`;
        if (seen.has(key)) return;
        seen.add(key);
        matches.push({
          dossierId: d.id,
          dossierCode: d.code,
          dossierTitle: d.title,
          dossierStatus: d.status,
          matchedEntity: entity,
          roleInDossier,
          severity,
        });
      };

      // Si on cherche à représenter une entité qui est partie adverse dans un dossier actif => Conflit avéré !
      // Si on met en cause une entité déjà cliente active du cabinet => Conflit avéré !
      pushMatch(
        d.clientName,
        'client',
        roleSeeking === 'adverse' && d.status !== 'cloture' ? 'conflit_avere' : 'vigilance'
      );
      pushMatch(
        d.insuredParty,
        'assure',
        roleSeeking === 'adverse' && d.status !== 'cloture' ? 'conflit_avere' : 'vigilance'
      );
      for (const co of d.coInsurers) {
        pushMatch(
          co.insurerName,
          'co_assureur',
          roleSeeking === 'adverse' && d.status !== 'cloture' ? 'conflit_avere' : 'vigilance'
        );
      }
      for (const adv of d.adverseParties) {
        pushMatch(
          adv.name,
          'partie_adverse',
          roleSeeking === 'client' && d.status !== 'cloture' ? 'conflit_avere' : 'vigilance'
        );
        pushMatch(adv.insurerName, 'partie_adverse', 'vigilance');
        pushMatch(adv.counselFirm, 'confrere_adverse', 'vigilance');
      }
    }
  }

  const hasSevere = matches.some((m) => m.severity === 'conflit_avere');
  const level: ConflictCheckReport['level'] = hasSevere
    ? 'conflit_avere'
    : matches.length > 0
      ? 'vigilance'
      : 'aucun';

  let recommendation = 'Aucun recoupement détecté dans la base du cabinet (Paris, La Rochelle, Marseille).';
  if (level === 'conflit_avere') {
    recommendation =
      'Alerte déontologique RIN (Art. 4.1) : au moins une entité intervient en position opposée dans un dossier actif. Validation requise par un associé gérant avant ouverture.';
  } else if (level === 'vigilance') {
    recommendation =
      'Point de vigilance : une entité ou compagnie figure déjà au portefeuille DBM (client habituel ou assureur récurrent). Vérifier l’absence d’intérêt opposé.';
  }

  return {
    query: cleanQueries.join(' / '),
    level,
    matches,
    recommendation,
  };
}

// ============================================================================
// 3. MOTEUR DE FACTURATION DÉTERMINISTE, TVA vs DÉBOURS & CO-ASSURANCE
// ============================================================================

export function getNextInvoiceNumber(invoices: Invoice[], year = 2026): string {
  const prefix = `DBM-${year}-`;
  let maxSeq = 0;
  for (const inv of invoices) {
    if (inv.invoiceNumber.startsWith(prefix)) {
      const n = parseInt(inv.invoiceNumber.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > maxSeq) {
        maxSeq = n;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export interface InvoiceBreakdown {
  lines: InvoiceLine[];
  honorairesHT: number;
  fraisHT: number;
  deboursNoVAT: number;
  subtotalTaxableHT: number;
  vatAmount: number;
  totalTTC: number;
  provisionDeducted: number;
  netPayableTTC: number;
}

export function computeInvoiceBreakdown(params: {
  timeEntries: TimeEntry[];
  expenses: ExpenseItem[];
  provisionDeducted?: number;
  vatRate?: number;
  shareRatio?: number; // 1 for 100%, or 0.60 for 60% co-assurance
}): InvoiceBreakdown {
  const vatRate = params.vatRate ?? STANDARD_VAT_RATE;
  const ratio = params.shareRatio ?? 1;
  const lines: InvoiceLine[] = [];

  // Regroupement déterministe des diligences par taux horaire & catégorie pour une note lisible
  const eligibleTime = params.timeEntries.filter((t) => t.billingStatus === 'a_facturer');
  const timeByCatRate = new Map<string, TimeEntry[]>();
  for (const t of eligibleTime) {
    const key = `${t.category}:${t.hourlyRateHT}`;
    const list = timeByCatRate.get(key) || [];
    list.push(t);
    timeByCatRate.set(key, list);
  }

  let idx = 1;
  for (const [, group] of timeByCatRate) {
    const rawHours = group.reduce((acc, g) => acc + g.hours, 0);
    const rate = group[0].hourlyRateHT;
    const lineHT = roundCents(rawHours * rate * ratio);
    const lineVAT = roundCents(lineHT * vatRate);
    const lineTTC = roundCents(lineHT + lineVAT);
    const catLabel = group[0].category.replace(/_/g, ' ');
    lines.push({
      id: `line-h-${idx++}`,
      kind: 'honoraires',
      label: `Diligences — ${catLabel} (${group.length} prestation${group.length > 1 ? 's' : ''})`,
      quantity: roundCents(rawHours * ratio),
      unit: 'h',
      unitPriceHT: rate,
      totalHT: lineHT,
      vatRate,
      vatAmount: lineVAT,
      totalTTC: lineTTC,
      sourceTimeEntryIds: group.map((g) => g.id),
    });
  }

  const eligibleExpenses = params.expenses.filter((e) => e.billingStatus === 'a_facturer');
  for (const exp of eligibleExpenses) {
    const isDebours = exp.kind === 'debours_exonere_tva';
    const appliedVatRate = isDebours ? 0 : vatRate;
    const lineHT = roundCents(exp.amountHT * ratio);
    const lineVAT = isDebours ? 0 : roundCents(lineHT * appliedVatRate);
    const lineTTC = roundCents(lineHT + lineVAT);
    lines.push({
      id: `line-e-${idx++}`,
      kind: isDebours ? 'debours' : 'frais',
      label: `${isDebours ? 'Débours (exonéré TVA — art. 267-II CGI)' : 'Frais refacturable'} : ${exp.label}`,
      quantity: 1,
      unit: 'forfait',
      unitPriceHT: lineHT,
      totalHT: lineHT,
      vatRate: appliedVatRate,
      vatAmount: lineVAT,
      totalTTC: lineTTC,
      sourceExpenseIds: [exp.id],
    });
  }

  const honorairesHT = roundCents(
    lines.filter((l) => l.kind === 'honoraires').reduce((s, l) => s + l.totalHT, 0)
  );
  const fraisHT = roundCents(
    lines.filter((l) => l.kind === 'frais').reduce((s, l) => s + l.totalHT, 0)
  );
  const deboursNoVAT = roundCents(
    lines.filter((l) => l.kind === 'debours').reduce((s, l) => s + l.totalHT, 0)
  );

  const subtotalTaxableHT = roundCents(honorairesHT + fraisHT);
  const vatAmount = roundCents(subtotalTaxableHT * vatRate);
  const totalTTC = roundCents(subtotalTaxableHT + vatAmount + deboursNoVAT);
  const provisionDeducted = roundCents((params.provisionDeducted ?? 0) * ratio);
  const netPayableTTC = roundCents(Math.max(0, totalTTC - provisionDeducted));

  return {
    lines,
    honorairesHT,
    fraisHT,
    deboursNoVAT,
    subtotalTaxableHT,
    vatAmount,
    totalTTC,
    provisionDeducted,
    netPayableTTC,
  };
}

export function buildInvoicesWithCoInsurance(params: {
  dossier: Dossier;
  existingInvoices: Invoice[];
  timeEntries: TimeEntry[];
  expenses: ExpenseItem[];
  subject: string;
  issueDate: string;
  dueDate: string;
  provisionDeducted?: number;
  splitCoInsurance: boolean;
  customCoInsurers?: CoInsurerShare[];
}): Invoice[] {
  const { dossier, existingInvoices, timeEntries, expenses, subject, issueDate, dueDate } = params;
  const activeTime = timeEntries.filter((t) => t.billingStatus === 'a_facturer');
  const activeExp = expenses.filter((e) => e.billingStatus === 'a_facturer');

  if (activeTime.length === 0 && activeExp.length === 0) {
    throw new Error('Aucune diligence ni frais facturable sélectionné (verrou anti-double facturation).');
  }

  const shares = params.splitCoInsurance
    ? params.customCoInsurers ?? dossier.coInsurers
    : [];

  if (params.splitCoInsurance && shares.length >= 2) {
    const sumPct = roundCents(shares.reduce((s, c) => s + c.percentage, 0));
    if (Math.abs(sumPct - 100) > 0.01) {
      throw new Error(`La somme des quotes-parts de co-assurance doit faire 100% (actuellement ${sumPct}%).`);
    }

    // Calcul du total global 100% pour garantir la réconciliation exacte au centime
    const globalTotals = computeInvoiceBreakdown({
      timeEntries: activeTime,
      expenses: activeExp,
      provisionDeducted: params.provisionDeducted,
      shareRatio: 1,
    });

    const created: Invoice[] = [];
    let runningInvoices = [...existingInvoices];

    shares.forEach((share, index) => {
      const isLast = index === shares.length - 1;
      const ratio = share.percentage / 100;
      const breakdown = computeInvoiceBreakdown({
        timeEntries: activeTime,
        expenses: activeExp,
        provisionDeducted: params.provisionDeducted,
        shareRatio: ratio,
      });

      // Ajustement du dernier centime pour que la somme des quotes-parts == 100% exact
      if (isLast && created.length > 0) {
        const prevSumHon = created.reduce((s, i) => s + i.honorairesHT, 0);
        const prevSumFrais = created.reduce((s, i) => s + i.fraisHT, 0);
        const prevSumDeb = created.reduce((s, i) => s + i.deboursNoVAT, 0);
        const prevSumProv = created.reduce((s, i) => s + i.provisionDeducted, 0);

        breakdown.honorairesHT = roundCents(globalTotals.honorairesHT - prevSumHon);
        breakdown.fraisHT = roundCents(globalTotals.fraisHT - prevSumFrais);
        breakdown.deboursNoVAT = roundCents(globalTotals.deboursNoVAT - prevSumDeb);
        breakdown.subtotalTaxableHT = roundCents(breakdown.honorairesHT + breakdown.fraisHT);
        breakdown.vatAmount = roundCents(breakdown.subtotalTaxableHT * STANDARD_VAT_RATE);
        breakdown.totalTTC = roundCents(
          breakdown.subtotalTaxableHT + breakdown.vatAmount + breakdown.deboursNoVAT
        );
        breakdown.provisionDeducted = roundCents(
          (params.provisionDeducted ?? 0) - prevSumProv
        );
        breakdown.netPayableTTC = roundCents(
          Math.max(0, breakdown.totalTTC - breakdown.provisionDeducted)
        );
      }

      const invoiceNumber = getNextInvoiceNumber(runningInvoices);
      const inv: Invoice = {
        id: `inv-${Date.now()}-${index}`,
        invoiceNumber,
        dossierId: dossier.id,
        dossierCode: dossier.code,
        office: dossier.office,
        issueDate,
        dueDate,
        recipientName: `${share.insurerName} (${share.isLeader ? 'Apériteur' : 'Co-assureur'} — ${share.percentage}%)`,
        recipientAddress: share.billingAddress || dossier.clientAddress,
        recipientReference: share.claimReference || dossier.clientReference,
        sharePercentage: share.percentage,
        isCoInsuranceSplit: true,
        subject: `${subject} [Quote-part ${share.percentage}%]`,
        ...breakdown,
        status: 'emise',
      };
      created.push(inv);
      runningInvoices.push(inv);
    });

    return created;
  }

  const breakdown = computeInvoiceBreakdown({
    timeEntries: activeTime,
    expenses: activeExp,
    provisionDeducted: params.provisionDeducted,
    shareRatio: 1,
  });

  const invoiceNumber = getNextInvoiceNumber(existingInvoices);
  return [
    {
      id: `inv-${Date.now()}`,
      invoiceNumber,
      dossierId: dossier.id,
      dossierCode: dossier.code,
      office: dossier.office,
      issueDate,
      dueDate,
      recipientName: dossier.clientName,
      recipientAddress: dossier.clientAddress,
      recipientReference: dossier.clientReference,
      subject,
      ...breakdown,
      status: 'emise',
    },
  ];
}

export function buildCreditNote(
  originalInvoice: Invoice,
  existingInvoices: Invoice[],
  reason: string,
  issueDate: string
): Invoice {
  if (originalInvoice.isCreditNote) {
    throw new Error('Impossible d’émettre un avoir sur un avoir.');
  }
  if (originalInvoice.status === 'annulee_par_avoir') {
    throw new Error('Cette facture a déjà été annulée par un avoir.');
  }
  const invoiceNumber = getNextInvoiceNumber(existingInvoices);
  return {
    id: `inv-av-${Date.now()}`,
    invoiceNumber,
    dossierId: originalInvoice.dossierId,
    dossierCode: originalInvoice.dossierCode,
    office: originalInvoice.office,
    issueDate,
    dueDate: issueDate,
    recipientName: originalInvoice.recipientName,
    recipientAddress: originalInvoice.recipientAddress,
    recipientReference: originalInvoice.recipientReference,
    subject: `AVOIR sur facture ${originalInvoice.invoiceNumber} — ${reason}`,
    lines: originalInvoice.lines.map((l) => ({
      ...l,
      id: `av-${l.id}`,
      totalHT: -l.totalHT,
      vatAmount: -l.vatAmount,
      totalTTC: -l.totalTTC,
    })),
    honorairesHT: -originalInvoice.honorairesHT,
    fraisHT: -originalInvoice.fraisHT,
    deboursNoVAT: -originalInvoice.deboursNoVAT,
    subtotalTaxableHT: -originalInvoice.subtotalTaxableHT,
    vatAmount: -originalInvoice.vatAmount,
    totalTTC: -originalInvoice.totalTTC,
    provisionDeducted: -originalInvoice.provisionDeducted,
    netPayableTTC: -originalInvoice.netPayableTTC,
    status: 'payee',
    paidDate: issueDate,
    isCreditNote: true,
    relatedInvoiceId: originalInvoice.id,
    creditReason: reason,
  };
}

// ============================================================================
// 4. SÉLECTEURS DE PILOTAGE CABINET & FINANCIERS
// ============================================================================

export function computeDossierFinancials(dossier: Dossier, state: CabinetState) {
  const dTime = state.timeEntries.filter((t) => t.dossierId === dossier.id);
  const dExp = state.expenses.filter((e) => e.dossierId === dossier.id);
  const dInvs = state.invoices.filter((i) => i.dossierId === dossier.id);
  const dCarpa = state.carpaMovements.filter((c) => c.dossierId === dossier.id);

  const totalHours = roundCents(dTime.reduce((s, t) => s + t.hours, 0));
  const unbilledTime = dTime.filter((t) => t.billingStatus === 'a_facturer');
  const unbilledHours = roundCents(unbilledTime.reduce((s, t) => s + t.hours, 0));
  const unbilledTimeHT = roundCents(
    unbilledTime.reduce((s, t) => s + t.hours * t.hourlyRateHT, 0)
  );

  const unbilledExp = dExp.filter((e) => e.billingStatus === 'a_facturer');
  const unbilledExpensesHT = roundCents(unbilledExp.reduce((s, e) => s + e.amountHT, 0));
  const unbilledTotalHT = roundCents(unbilledTimeHT + unbilledExpensesHT);

  const billedHT = roundCents(
    dInvs.reduce((s, i) => s + i.subtotalTaxableHT + i.deboursNoVAT, 0)
  );
  const paidTTC = roundCents(
    dInvs.filter((i) => i.status === 'payee').reduce((s, i) => s + i.netPayableTTC, 0)
  );
  const carpaBalance = roundCents(
    dCarpa.reduce(
      (s, c) => s + (c.direction === 'encaissement_tiers' ? c.amount : -c.amount),
      0
    )
  );

  const thresholdExceeded = unbilledTotalHT >= dossier.billingThresholdHT;

  return {
    totalHours,
    unbilledHours,
    unbilledTimeHT,
    unbilledExpensesHT,
    unbilledTotalHT,
    billedHT,
    paidTTC,
    carpaBalance,
    thresholdExceeded,
  };
}

export function computeCabinetKPIs(state: CabinetState, officeFilter: OfficeId | 'all' = 'all') {
  const dossiers =
    officeFilter === 'all'
      ? state.dossiers
      : state.dossiers.filter((d) => d.office === officeFilter);
  const dossierIds = new Set(dossiers.map((d) => d.id));

  const activeDossiers = dossiers.filter((d) => d.status !== 'cloture');
  const unbilledTime = state.timeEntries.filter(
    (t) => dossierIds.has(t.dossierId) && t.billingStatus === 'a_facturer'
  );
  const unbilledExp = state.expenses.filter(
    (e) => dossierIds.has(e.dossierId) && e.billingStatus === 'a_facturer'
  );

  const wipTimeHT = roundCents(
    unbilledTime.reduce((s, t) => s + t.hours * t.hourlyRateHT, 0)
  );
  const wipExpensesHT = roundCents(unbilledExp.reduce((s, e) => s + e.amountHT, 0));
  const totalWipHT = roundCents(wipTimeHT + wipExpensesHT);
  const wipHours = roundCents(unbilledTime.reduce((s, t) => s + t.hours, 0));

  const invoices = state.invoices.filter((i) =>
    officeFilter === 'all' ? true : i.office === officeFilter
  );
  const totalBilledHT = roundCents(
    invoices.reduce((s, i) => s + i.subtotalTaxableHT, 0)
  );
  const overdueInvoices = invoices.filter((i) => i.status === 'en_retard');
  const overdueTTC = roundCents(
    overdueInvoices.reduce((s, i) => s + i.netPayableTTC, 0)
  );

  const carpaMovements = state.carpaMovements.filter((c) => dossierIds.has(c.dossierId));
  const carpaSegregatedBalance = roundCents(
    carpaMovements.reduce(
      (s, c) => s + (c.direction === 'encaissement_tiers' ? c.amount : -c.amount),
      0
    )
  );

  const totalStakesHT = roundCents(
    activeDossiers.reduce((s, d) => s + d.stakeHT, 0)
  );

  const missingReceiptsCount = state.expenses.filter(
    (e) => dossierIds.has(e.dossierId) && !e.hasReceipt
  ).length;

  return {
    activeDossiersCount: activeDossiers.length,
    wipHours,
    wipTimeHT,
    wipExpensesHT,
    totalWipHT,
    totalBilledHT,
    overdueCount: overdueInvoices.length,
    overdueTTC,
    carpaSegregatedBalance,
    totalStakesHT,
    missingReceiptsCount,
  };
}

export function getUrgentEvents(
  state: CabinetState,
  officeFilter: OfficeId | 'all' = 'all',
  referenceDateIso = new Date().toISOString().slice(0, 10)
): Array<ProceduralEvent & { daysRemaining: number }> {
  const refMs = Date.parse(`${referenceDateIso}T00:00:00Z`);
  return state.events
    .filter(
      (ev) =>
        ev.status === 'a_faire' &&
        (officeFilter === 'all' || ev.office === officeFilter)
    )
    .map((ev) => {
      const dueMs = Date.parse(`${ev.dueDate}T00:00:00Z`);
      const daysRemaining = Math.round((dueMs - refMs) / (1000 * 60 * 60 * 24));
      return { ...ev, daysRemaining };
    })
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function computeOfficeStats(state: CabinetState) {
  const offices: OfficeId[] = ['paris', 'larochelle', 'marseille'];
  return offices.map((office) => {
    const dossiers = state.dossiers.filter((d) => d.office === office && d.status !== 'cloture');
    const dossierIds = new Set(state.dossiers.filter((d) => d.office === office).map((d) => d.id));
    const hours = roundCents(
      state.timeEntries
        .filter((t) => dossierIds.has(t.dossierId))
        .reduce((s, t) => s + t.hours, 0)
    );
    const wipHT = roundCents(
      state.timeEntries
        .filter((t) => dossierIds.has(t.dossierId) && t.billingStatus === 'a_facturer')
        .reduce((s, t) => s + t.hours * t.hourlyRateHT, 0)
    );
    const billedHT = roundCents(
      state.invoices
        .filter((i) => i.office === office)
        .reduce((s, i) => s + i.subtotalTaxableHT, 0)
    );
    return {
      office,
      activeCount: dossiers.length,
      hours,
      wipHT,
      billedHT,
    };
  });
}

export function computeMonthlyAccounting(state: CabinetState) {
  const byMonth = new Map<
    string,
    {
      month: string;
      revenueHT: number;
      vatCollected: number;
      deboursPassedThrough: number;
      expensesHT: number;
      vatDeductible: number;
      netVatDue: number;
      invoiceCount: number;
    }
  >();

  const ensureMonth = (month: string) => {
    if (!byMonth.has(month)) {
      byMonth.set(month, {
        month,
        revenueHT: 0,
        vatCollected: 0,
        deboursPassedThrough: 0,
        expensesHT: 0,
        vatDeductible: 0,
        netVatDue: 0,
        invoiceCount: 0,
      });
    }
    return byMonth.get(month)!;
  };

  for (const inv of state.invoices) {
    const month = inv.issueDate.slice(0, 7);
    const row = ensureMonth(month);
    row.revenueHT = roundCents(row.revenueHT + inv.subtotalTaxableHT);
    row.vatCollected = roundCents(row.vatCollected + inv.vatAmount);
    row.deboursPassedThrough = roundCents(row.deboursPassedThrough + inv.deboursNoVAT);
    row.invoiceCount += 1;
  }

  for (const exp of state.expenses) {
    const month = exp.date.slice(0, 7);
    const row = ensureMonth(month);
    row.expensesHT = roundCents(row.expensesHT + exp.amountHT);
    row.vatDeductible = roundCents(row.vatDeductible + exp.vatAmount);
  }

  for (const row of byMonth.values()) {
    row.netVatDue = roundCents(row.vatCollected - row.vatDeductible);
  }

  return Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month));
}
