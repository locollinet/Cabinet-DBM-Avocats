import { describe, expect, it } from 'vitest';
import {
  buildCreditNote,
  buildInvoicesWithCoInsurance,
  calculateLegalDeadline,
  checkConflictOfInterest,
  computeInvoiceBreakdown,
  getNextInvoiceNumber,
  roundCents,
} from '../src/domain/legalRules';
import { createInitialCabinetState } from '../src/domain/seed';

describe('Moteur Juridique DBM — Prescriptions, Conflits RIN & Facturation', () => {
  it('calcule une prescription transport L.133-6 avec prorogation week-end (art. 642 CPC)', () => {
    // 2025-07-11 + 1 an = 2026-07-11 (Samedi) -> prorogé au lundi 2026-07-13
    const res = calculateLegalDeadline('2025-07-11', 'transport_l133_6');
    expect(res.rawExpirationDate).toBe('2026-07-11');
    expect(res.effectiveExpirationDate).toBe('2026-07-13');
    expect(res.prorogatedArt642).toBe(true);
    expect(res.prorogationReason).toContain('642 CPC');
  });

  it('proroge au-delà d’un jour férié français (14 juillet)', () => {
    // 2025-07-14 + 1 an = 2026-07-14 (Mardi férié) -> 2026-07-15
    const res = calculateLegalDeadline('2025-07-14', 'transport_l133_6');
    expect(res.effectiveExpirationDate).toBe('2026-07-15');
    expect(res.prorogatedArt642).toBe(true);
  });

  it('détecte un conflit d’intérêts RIN avéré si une partie adverse active est proposée comme client', () => {
    const state = createInitialCabinetState();
    const report = checkConflictOfInterest(['SNCF Réseau'], state.dossiers, 'client');
    expect(report.level).toBe('conflit_avere');
    expect(report.matches.some((m) => m.dossierCode === 'DBM-26-001')).toBe(true);
  });

  it('retourne aucun conflit pour une entité étrangère au portefeuille', () => {
    const state = createInitialCabinetState();
    const report = checkConflictOfInterest(['Société Inconnue du Nord'], state.dossiers, 'client');
    expect(report.level).toBe('aucun');
    expect(report.matches).toHaveLength(0);
  });

  it('applique la TVA 20% sur honoraires/frais et 0% TVA sur les débours (art. 267-II CGI)', () => {
    const state = createInitialCabinetState();
    const dos004Time = state.timeEntries.filter(
      (t) => t.dossierId === 'dos_004' && t.billingStatus === 'a_facturer'
    );
    const dos004Exp = state.expenses.filter(
      (e) => e.dossierId === 'dos_004' && e.billingStatus === 'a_facturer'
    );

    const breakdown = computeInvoiceBreakdown({
      timeEntries: dos004Time,
      expenses: dos004Exp,
    });

    // 2.5h * 420 + 4.0h * 240 = 1050 + 960 = 2010 € HT honoraires
    expect(breakdown.honorairesHT).toBe(2010);
    // Débours commissaire de justice = 340 € (0% TVA)
    expect(breakdown.deboursNoVAT).toBe(340);
    expect(breakdown.vatAmount).toBe(402); // 20% de 2010
    expect(breakdown.totalTTC).toBe(2752); // 2010 + 402 + 340
  });

  it('ventile une facture en co-assurance 60/40 au centime exact et bloque la double facturation', () => {
    const state = createInitialCabinetState();
    const dos001 = state.dossiers.find((d) => d.id === 'dos_001')!;
    const timeList = state.timeEntries.filter(
      (t) => t.dossierId === 'dos_001' && t.billingStatus === 'a_facturer'
    );
    const expList = state.expenses.filter(
      (e) => e.dossierId === 'dos_001' && e.billingStatus === 'a_facturer'
    );

    const global = computeInvoiceBreakdown({ timeEntries: timeList, expenses: expList });

    const created = buildInvoicesWithCoInsurance({
      dossier: dos001,
      existingInvoices: state.invoices,
      timeEntries: timeList,
      expenses: expList,
      subject: 'Note Dire n°2',
      issueDate: '2026-12-05',
      dueDate: '2027-01-05',
      splitCoInsurance: true,
    });

    expect(created).toHaveLength(2);
    expect(created[0].invoiceNumber).toBe(getNextInvoiceNumber(state.invoices));
    expect(created[1].invoiceNumber).toBe('DBM-2026-050');
    expect(roundCents(created[0].honorairesHT + created[1].honorairesHT)).toBe(global.honorairesHT);
    expect(roundCents(created[0].fraisHT + created[1].fraisHT)).toBe(global.fraisHT);

    // Verrou anti-double facturation : si items déjà facturés, refuse d'émettre
    const alreadyBilledTime = timeList.map((t) => ({ ...t, billingStatus: 'facture' as const }));
    expect(() =>
      buildInvoicesWithCoInsurance({
        dossier: dos001,
        existingInvoices: state.invoices,
        timeEntries: alreadyBilledTime,
        expenses: [],
        subject: 'Double',
        issueDate: '2026-12-05',
        dueDate: '2027-01-05',
        splitCoInsurance: false,
      })
    ).toThrow();
  });

  it('émet un avoir rectificatif exactement opposé à la facture d’origine', () => {
    const state = createInitialCabinetState();
    const orig = state.invoices[0];
    const avoir = buildCreditNote(orig, state.invoices, 'Erreur imputation', '2026-12-05');
    expect(avoir.isCreditNote).toBe(true);
    expect(avoir.netPayableTTC).toBe(-orig.netPayableTTC);
    expect(avoir.vatAmount).toBe(-orig.vatAmount);
  });
});
