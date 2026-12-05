import { describe, expect, it } from 'vitest';
import { createInitialCabinetState } from '../src/domain/seed';
import {
  generateBordereauDocxBlob,
  generateInvoiceDocxBlob,
  generateLegalNoteDocxBlob,
} from '../src/infra/docxExport';
import { buildAccountingCsvContent } from '../src/infra/excelExport';

describe('Exports Natifs Word (.docx) & Comptable Excel (.csv)', () => {
  it('génère des fichiers .docx valides (signature ZIP PK) pour Note d’honoraires, Bordereau et Note Juridique', async () => {
    const state = createInitialCabinetState();
    const dos001 = state.dossiers.find((d) => d.id === 'dos_001')!;
    const inv = state.invoices[0];
    const pieces = state.pieces.filter((p) => p.dossierId === dos001.id);

    const invBlob = await generateInvoiceDocxBlob(inv, dos001, state);
    const bordBlob = await generateBordereauDocxBlob(dos001, pieces);
    const noteBlob = await generateLegalNoteDocxBlob(
      'Note de synthèse',
      dos001,
      'Paragraphe 1.\n\nParagraphe 2.'
    );

    for (const blob of [invBlob, bordBlob, noteBlob]) {
      expect(blob.size).toBeGreaterThan(2000);
      const buf = await new Promise<Uint8Array>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
      });
      // Signature ZIP / DOCX = "PK"
      expect(buf[0]).toBe(0x50);
      expect(buf[1]).toBe(0x4b);
    }
  });

  it('génère un export CSV comptable complet avec section CARPA séparée et BOM UTF-8', () => {
    const state = createInitialCabinetState();
    const csv = buildAccountingCsvContent(state);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('SYNTHESE MENSUELLE TVA CABINET DBM');
    expect(csv).toContain('DBM-2026-045');
    expect(csv).toContain('REGISTRE CARPA SEPARE');
    expect(csv).toContain('CARPA-PAR-2026-09184');
  });
});
