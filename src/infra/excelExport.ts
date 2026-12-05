import { computeMonthlyAccounting } from '../domain/legalRules';
import { OFFICE_LABELS, type CabinetState } from '../domain/types';

function csvEscape(val: string | number | boolean | undefined): string {
  const str = val === undefined ? '' : String(val);
  if (/[;"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildAccountingCsvContent(state: CabinetState): string {
  const lines: string[] = [];
  lines.push('=== SYNTHESE MENSUELLE TVA CABINET DBM (DELRUE BOYER MARIEN) ===');
  lines.push(
    [
      'Mois',
      'Nb Factures',
      'Recettes Taxables HT (EUR)',
      'TVA Collectee (EUR)',
      'Debours Exoneres 0% TVA (EUR)',
      'Depenses HT (EUR)',
      'TVA Deductible (EUR)',
      'TVA Nette Due (EUR)',
    ].join(';')
  );

  for (const row of computeMonthlyAccounting(state)) {
    lines.push(
      [
        row.month,
        row.invoiceCount,
        row.revenueHT.toFixed(2).replace('.', ','),
        row.vatCollected.toFixed(2).replace('.', ','),
        row.deboursPassedThrough.toFixed(2).replace('.', ','),
        row.expensesHT.toFixed(2).replace('.', ','),
        row.vatDeductible.toFixed(2).replace('.', ','),
        row.netVatDue.toFixed(2).replace('.', ','),
      ]
        .map(csvEscape)
        .join(';')
    );
  }

  lines.push('');
  lines.push('=== JOURNAL DES FACTURES & AVOIRS ===');
  lines.push(
    [
      'Numero',
      'Date Emission',
      'Dossier',
      'Bureau',
      'Destinataire',
      'Honoraires HT',
      'Frais HT',
      'TVA 20%',
      'Debours 0%',
      'Net a Payer TTC',
      'Statut',
    ].join(';')
  );

  for (const inv of state.invoices) {
    lines.push(
      [
        inv.invoiceNumber,
        inv.issueDate,
        inv.dossierCode,
        OFFICE_LABELS[inv.office],
        inv.recipientName,
        inv.honorairesHT.toFixed(2).replace('.', ','),
        inv.fraisHT.toFixed(2).replace('.', ','),
        inv.vatAmount.toFixed(2).replace('.', ','),
        inv.deboursNoVAT.toFixed(2).replace('.', ','),
        inv.netPayableTTC.toFixed(2).replace('.', ','),
        inv.status,
      ]
        .map(csvEscape)
        .join(';')
    );
  }

  lines.push('');
  lines.push('=== REGISTRE CARPA SEPARE (FONDS TIERS - HORS CA CABINET) ===');
  lines.push(
    ['Date', 'Reference CARPA', 'Dossier', 'Sens', 'Contrepartie', 'Montant (EUR)', 'Statut'].join(';')
  );
  for (const c of state.carpaMovements) {
    lines.push(
      [
        c.date,
        c.carpaReference,
        c.dossierCode,
        c.direction,
        c.counterparty,
        c.amount.toFixed(2).replace('.', ','),
        c.status,
      ]
        .map(csvEscape)
        .join(';')
    );
  }

  // UTF-8 BOM for direct opening in Microsoft Excel FR
  return '\uFEFF' + lines.join('\r\n');
}
