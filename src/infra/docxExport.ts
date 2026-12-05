import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { formatEur } from '../domain/legalRules';
import {
  OFFICE_DETAILS,
  type CabinetState,
  type Dossier,
  type DossierPiece,
  type Invoice,
} from '../domain/types';

const DBM_NAVY_HEX = '02085A';
const DBM_AZURE_HEX = '015292';
const DBM_GOLD_HEX = 'B5945B';
const BORDER_GRAY_HEX = 'D8DEE9';

function headerParagraphs(officeId: Dossier['office']): Paragraph[] {
  const office = OFFICE_DETAILS[officeId];
  return [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: 'DBM AVOCATS',
          bold: true,
          size: 32,
          color: DBM_NAVY_HEX,
          font: 'Georgia',
        }),
        new TextRun({
          text: '   |   DELRUE · BOYER · MARIEN',
          size: 20,
          color: DBM_GOLD_HEX,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: `${office.barreau} — ${office.address} · Tél. ${office.phone} · ${office.email}`,
          size: 17,
          color: '475569',
        }),
      ],
    }),
  ];
}

function footerParagraph(): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 320 },
    children: [
      new TextRun({
        text: 'Cabinet DBM (Delrue Boyer Marien) — Paris (65 rue du Rocher) · La Rochelle (7 av. de la Porte Neuve) · Marseille (3 bd de Louvain)',
        size: 15,
        color: '64748B',
      }),
    ],
  });
}

function cell(text: string, opts?: { bold?: boolean; alignRight?: boolean; fill?: string; color?: string }) {
  return new TableCell({
    shading: opts?.fill ? { fill: opts.fill } : undefined,
    margins: { top: 90, bottom: 90, left: 120, right: 120 },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GRAY_HEX },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GRAY_HEX },
      left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GRAY_HEX },
      right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GRAY_HEX },
    },
    children: [
      new Paragraph({
        alignment: opts?.alignRight ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts?.bold,
            size: 19,
            color: opts?.color || '171C28',
          }),
        ],
      }),
    ],
  });
}

export async function generateInvoiceDocxBlob(
  invoice: Invoice,
  dossier: Dossier | undefined,
  state: CabinetState
): Promise<Blob> {
  const leadPartner = state.lawyers.find((l) => l.id === dossier?.leadPartnerId);

  const tableRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        cell('Désignation des diligences / frais / débours', { bold: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('Qté', { bold: true, alignRight: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('P.U. HT', { bold: true, alignRight: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('TVA', { bold: true, alignRight: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('Montant HT', { bold: true, alignRight: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
      ],
    }),
    ...invoice.lines.map(
      (line) =>
        new TableRow({
          children: [
            cell(line.label),
            cell(`${line.quantity} ${line.unit}`, { alignRight: true }),
            cell(formatEur(line.unitPriceHT), { alignRight: true }),
            cell(line.vatRate === 0 ? 'Exonéré (0%)' : `${Math.round(line.vatRate * 100)}%`, { alignRight: true }),
            cell(formatEur(line.totalHT), { alignRight: true, bold: true }),
          ],
        })
    ),
  ];

  const doc = new Document({
    sections: [
      {
        children: [
          ...headerParagraphs(invoice.office),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 120, after: 100 },
            children: [
              new TextRun({
                text: invoice.isCreditNote
                  ? `AVOIR N° ${invoice.invoiceNumber}`
                  : `NOTE D’HONORAIRES ET DE DÉBOURS N° ${invoice.invoiceNumber}`,
                bold: true,
                size: 28,
                color: DBM_NAVY_HEX,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: 'Date d’émission : ', bold: true, size: 20 }),
              new TextRun({ text: `${invoice.issueDate}   |   Échéance : ${invoice.dueDate}`, size: 20 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: 'Dossier DBM : ', bold: true, size: 20 }),
              new TextRun({
                text: `${invoice.dossierCode}${dossier ? ` — ${dossier.title}` : ''}`,
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: 'Associé responsable : ', bold: true, size: 20 }),
              new TextRun({ text: leadPartner?.name || 'Me Étienne Boyer', size: 20 }),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 120 },
            children: [
              new TextRun({ text: 'À l’attention de : ', bold: true, size: 20, color: DBM_AZURE_HEX }),
              new TextRun({
                text: `${invoice.recipientName} — ${invoice.recipientAddress}${
                  invoice.recipientReference ? ` (Réf. sinistre : ${invoice.recipientReference})` : ''
                }`,
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({ text: 'Objet : ', bold: true, size: 20 }),
              new TextRun({ text: invoice.subject, size: 20 }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows,
          }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 180, after: 40 },
            children: [
              new TextRun({ text: `Honoraires HT : ${formatEur(invoice.honorairesHT)}`, size: 20 }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 40 },
            children: [
              new TextRun({ text: `Frais refacturables HT : ${formatEur(invoice.fraisHT)}`, size: 20 }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 40 },
            children: [
              new TextRun({ text: `TVA 20% (sur honoraires et frais) : ${formatEur(invoice.vatAmount)}`, size: 20 }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: `Débours non soumis à TVA (art. 267-II CGI) : ${formatEur(invoice.deboursNoVAT)}`,
                size: 20,
              }),
            ],
          }),
          ...(invoice.provisionDeducted !== 0
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 40 },
                  children: [
                    new TextRun({
                      text: `Provision déjà versée déduite : - ${formatEur(invoice.provisionDeducted)}`,
                      size: 20,
                    }),
                  ],
                }),
              ]
            : []),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 80, after: 160 },
            children: [
              new TextRun({
                text: `NET À PAYER TTC : ${formatEur(invoice.netPayableTTC)}`,
                bold: true,
                size: 26,
                color: DBM_NAVY_HEX,
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 120 },
            children: [
              new TextRun({
                text: 'Règlement par virement bancaire à l’ordre de SELARL DBM Avocats (mentionner le numéro de facture). TVA acquittée sur les encaissements. En cas de retard, pénalités égales à 3× le taux d’intérêt légal + indemnité forfaitaire de 40 € (art. L.441-10 C. com.).',
                size: 16,
                color: '475569',
              }),
            ],
          }),
          footerParagraph(),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function generateBordereauDocxBlob(
  dossier: Dossier,
  pieces: DossierPiece[],
  authorName = 'Me Étienne Boyer'
): Promise<Blob> {
  const sortedPieces = [...pieces].sort((a, b) => a.number - b.number);
  const adverseSummary = dossier.adverseParties.map((a) => a.name).join(' / ') || 'Parties adverses';

  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        cell('N°', { bold: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('Intitulé de la pièce communiquée', { bold: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('Date', { bold: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
        cell('Statut RPVA', { bold: true, fill: DBM_NAVY_HEX, color: 'FFFFFF' }),
      ],
    }),
    ...sortedPieces.map(
      (p) =>
        new TableRow({
          children: [
            cell(`Pièce n°${p.number}`, { bold: true }),
            cell(p.title),
            cell(p.pieceDate),
            cell(p.communicatedRPVA ? `Communiquée (${p.communicatedAt || 'RPVA'})` : 'En préparation'),
          ],
        })
    ),
  ];

  const doc = new Document({
    sections: [
      {
        children: [
          ...headerParagraphs(dossier.office),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 140, after: 120 },
            children: [
              new TextRun({
                text: 'BORDEREAU DE COMMUNICATION DE PIÈCES',
                bold: true,
                size: 28,
                color: DBM_NAVY_HEX,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: 'Juridiction : ', bold: true, size: 20 }),
              new TextRun({ text: `${dossier.jurisdiction} (${dossier.rgNumber || 'RG en cours'})`, size: 20 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: 'POUR : ', bold: true, size: 20, color: DBM_AZURE_HEX }),
              new TextRun({
                text: `${dossier.clientName}${dossier.insuredParty ? ` / ${dossier.insuredParty}` : ''} (Ayant pour avocat ${authorName} — DBM Avocats)`,
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({ text: 'CONTRE : ', bold: true, size: 20, color: DBM_AZURE_HEX }),
              new TextRun({ text: adverseSummary, size: 20 }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: rows,
          }),
          footerParagraph(),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function generateLegalNoteDocxBlob(
  title: string,
  dossier: Dossier,
  content: string,
  authorName = 'Me Étienne Boyer'
): Promise<Blob> {
  const paragraphs = content
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        new Paragraph({
          spacing: { after: 110 },
          children: [new TextRun({ text: block, size: 21 })],
        })
    );

  const doc = new Document({
    sections: [
      {
        children: [
          ...headerParagraphs(dossier.office),
          new Paragraph({
            spacing: { before: 120, after: 80 },
            children: [
              new TextRun({ text: title.toUpperCase(), bold: true, size: 26, color: DBM_NAVY_HEX }),
            ],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: `Dossier ${dossier.code} — ${dossier.title} · Rédigé par ${authorName}`,
                italics: true,
                size: 19,
                color: '475569',
              }),
            ],
          }),
          ...paragraphs,
          footerParagraph(),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
