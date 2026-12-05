export type OfficeId = 'paris' | 'larochelle' | 'marseille';

export type PracticeArea =
  | 'transport_ferroviaire_routier'
  | 'risques_industriels_produits'
  | 'assurances_reassurance'
  | 'genie_civil_construction'
  | 'securite_sociale_fie'
  | 'contentieux_commercial';

export type LawyerRole = 'associe' | 'collaborateur' | 'honoraire' | 'direction_financiere';

export type UserPersonaId =
  | 'etienne_boyer'
  | 'leslie_marien'
  | 'baptiste_delrue'
  | 'thibaut_magnier'
  | 'direction_financiere';

export interface LawyerProfile {
  id: string;
  name: string;
  shortName: string;
  title: string;
  role: LawyerRole;
  office: OfficeId;
  barreau: string;
  hourlyRateHT: number;
  email: string;
  specialties: PracticeArea[];
  avatarInitials: string;
  accentColor: string;
}

export type FeeArrangementType = 'temps_passe' | 'forfait_etape' | 'mixte_resultat';

export interface CoInsurerShare {
  id: string;
  insurerName: string;
  claimReference?: string;
  percentage: number;
  isLeader: boolean;
  billingAddress: string;
}

export interface AdverseParty {
  id: string;
  name: string;
  roleLabel: string;
  insurerName?: string;
  counselName?: string;
  counselFirm?: string;
  counselBarreau?: string;
}

export interface TechnicalExpert {
  id: string;
  name: string;
  firm: string;
  specialty: string;
  kind: 'judiciaire' | 'amiable' | 'sapiteur';
}

export interface StakeHistoryItem {
  id: string;
  date: string; // YYYY-MM-DD
  amountHT: number;
  note: string;
}

export type DossierStatus =
  | 'instruction'
  | 'expertise_en_cours'
  | 'mise_en_etat'
  | 'plaidoirie_delibere'
  | 'appel'
  | 'cloture';

export interface Dossier {
  id: string;
  code: string; // e.g. DBM-26-001
  title: string;
  practiceArea: PracticeArea;
  office: OfficeId;
  status: DossierStatus;
  leadPartnerId: string;
  collaboratorId: string;
  clientName: string;
  clientReference?: string;
  clientAddress: string;
  insuredParty?: string;
  coInsurers: CoInsurerShare[];
  adverseParties: AdverseParty[];
  experts: TechnicalExpert[];
  jurisdiction: string;
  rgNumber?: string;
  proceduralStage: string;
  feeArrangement: FeeArrangementType;
  hourlyRateOverride?: number;
  billingThresholdHT: number;
  stakeHT: number;
  stakeHistory: StakeHistoryItem[];
  openedAt: string; // YYYY-MM-DD
  incidentDate?: string;
  summary: string;
  isPinned?: boolean;
}

export type ProceduralEventKind =
  | 'audience'
  | 'delai_rpva'
  | 'prescription'
  | 'accedit_expertise'
  | 'dire_a_expert'
  | 'deplacement';

export type ProceduralUrgency = 'critique' | 'haute' | 'normale';

export interface ProceduralEvent {
  id: string;
  dossierId: string;
  dossierCode: string;
  kind: ProceduralEventKind;
  title: string;
  dueDate: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm
  location?: string;
  office: OfficeId;
  legalBasis?: string;
  assignedToId: string;
  status: 'a_faire' | 'signifie_termine';
  urgency: ProceduralUrgency;
  notes?: string;
}

export type TimeCategory =
  | 'etude_dossier'
  | 'redaction_actes'
  | 'audience_plaidoirie'
  | 'expertise_accedit'
  | 'conseil_client'
  | 'deplacement';

export interface TimeEntry {
  id: string;
  dossierId: string;
  dossierCode: string;
  lawyerId: string;
  date: string; // YYYY-MM-DD
  category: TimeCategory;
  hours: number;
  hourlyRateHT: number;
  description: string;
  billingStatus: 'a_facturer' | 'facture' | 'non_facturable';
  invoiceId?: string;
  createdAt: string;
}

export type ExpenseKind = 'frais_refacturable_tva' | 'debours_exonere_tva';

export type ExpenseCategory =
  | 'train_transport'
  | 'deplacement_km'
  | 'hotel_repas'
  | 'huissier_commissaire'
  | 'timbre_fiscal_greffe'
  | 'traduction_technique'
  | 'sapiteur_constat';

export interface ExpenseItem {
  id: string;
  dossierId: string;
  dossierCode: string;
  lawyerId: string;
  date: string; // YYYY-MM-DD
  kind: ExpenseKind;
  category: ExpenseCategory;
  supplier: string;
  label: string;
  amountHT: number;
  vatRate: number; // 0 for débours, 0.2 or 0.1 for frais
  vatAmount: number;
  totalTTC: number;
  kilometers?: number;
  hasReceipt: boolean;
  receiptName?: string;
  billingStatus: 'a_facturer' | 'facture' | 'frais_cabinet';
  invoiceId?: string;
}

export interface CarpaMovement {
  id: string;
  dossierId: string;
  dossierCode: string;
  date: string; // YYYY-MM-DD
  direction: 'encaissement_tiers' | 'decaissement_beneficiaire' | 'prelevement_honoraires';
  counterparty: string;
  label: string;
  amount: number;
  carpaReference: string;
  availabilityDate: string; // J+21 jours ouvrés / bonne fin
  status: 'en_delai_bonne_fin' | 'disponible' | 'regle';
}

export interface DossierPiece {
  id: string;
  dossierId: string;
  number: number;
  title: string;
  pieceDate: string; // YYYY-MM-DD
  origin: 'client' | 'adverse' | 'expert' | 'juridiction';
  communicatedRPVA: boolean;
  communicatedAt?: string;
  notes?: string;
}

export interface InvoiceLine {
  id: string;
  kind: 'honoraires' | 'frais' | 'debours';
  label: string;
  quantity: number;
  unit: string;
  unitPriceHT: number;
  totalHT: number;
  vatRate: number; // 0.20 or 0
  vatAmount: number;
  totalTTC: number;
  sourceTimeEntryIds?: string[];
  sourceExpenseIds?: string[];
}

export interface Invoice {
  id: string;
  invoiceNumber: string; // DBM-2026-048
  dossierId: string;
  dossierCode: string;
  office: OfficeId;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  recipientName: string;
  recipientAddress: string;
  recipientReference?: string;
  sharePercentage?: number;
  isCoInsuranceSplit?: boolean;
  subject: string;
  lines: InvoiceLine[];
  honorairesHT: number;
  fraisHT: number;
  deboursNoVAT: number;
  subtotalTaxableHT: number;
  vatAmount: number;
  totalTTC: number;
  provisionDeducted: number;
  netPayableTTC: number;
  status: 'emise' | 'payee' | 'en_retard' | 'annulee_par_avoir';
  paidDate?: string;
  paymentMethod?: string;
  isCreditNote?: boolean;
  relatedInvoiceId?: string;
  creditReason?: string;
}

export interface ActiveTimerState {
  dossierId: string;
  category: TimeCategory;
  description: string;
  startedAtMs: number | null;
  accumulatedSeconds: number;
  running: boolean;
}

export interface CabinetState {
  lawyers: LawyerProfile[];
  dossiers: Dossier[];
  events: ProceduralEvent[];
  timeEntries: TimeEntry[];
  expenses: ExpenseItem[];
  carpaMovements: CarpaMovement[];
  pieces: DossierPiece[];
  invoices: Invoice[];
  lastUpdatedAt: string;
}

export const OFFICE_LABELS: Record<OfficeId, string> = {
  paris: 'Paris (Siège)',
  larochelle: 'La Rochelle',
  marseille: 'Marseille',
};

export const OFFICE_SHORT_LABELS: Record<OfficeId, string> = {
  paris: 'Paris',
  larochelle: 'La Rochelle',
  marseille: 'Marseille',
};

export const OFFICE_DETAILS: Record<
  OfficeId,
  { city: string; address: string; phone: string; email: string; barreau: string }
> = {
  paris: {
    city: 'Paris',
    address: '65 rue du Rocher, 75008 Paris',
    phone: '01 42 93 96 01',
    email: 'avocats@delrueboyermarien.com',
    barreau: 'Barreau de Paris',
  },
  larochelle: {
    city: 'La Rochelle',
    address: '7 avenue de la Porte Neuve, 17000 La Rochelle',
    phone: '05 46 50 88 86',
    email: 'larochelle@delrueboyermarien.com',
    barreau: 'Barreau de La Rochelle-Rochefort',
  },
  marseille: {
    city: 'Marseille',
    address: '3 boulevard de Louvain, 13008 Marseille',
    phone: '04 86 11 28 47',
    email: 'marseille@delrueboyermarien.com',
    barreau: 'Barreau de Marseille',
  },
};

export const PRACTICE_AREA_LABELS: Record<PracticeArea, string> = {
  transport_ferroviaire_routier: 'Transports (Ferroviaire / Routier / Maritime)',
  risques_industriels_produits: 'Risques Industriels & Produits',
  assurances_reassurance: 'Assurances & Réassurance',
  genie_civil_construction: 'Génie Civil, BTP & Construction',
  securite_sociale_fie: 'Sécurité Sociale & FIE',
  contentieux_commercial: 'Contentieux Commercial',
};

export const DOSSIER_STATUS_LABELS: Record<DossierStatus, string> = {
  instruction: 'Instruction / Ouverture',
  expertise_en_cours: 'Expertise Judiciaire / Amiable',
  mise_en_etat: 'Mise en état',
  plaidoirie_delibere: 'Plaidoirie / Délibéré',
  appel: 'En appel',
  cloture: 'Clôturé',
};

export const TIME_CATEGORY_LABELS: Record<TimeCategory, string> = {
  etude_dossier: 'Étude & Analyse technique',
  redaction_actes: 'Rédaction (Conclusions / Dire / Note)',
  audience_plaidoirie: 'Audience & Plaidoirie',
  expertise_accedit: 'Accédit & Réunion d’expertise',
  conseil_client: 'Conférence Client / Assureur',
  deplacement: 'Déplacement / Vacations trajet',
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  train_transport: 'Train / Avion / Transport',
  deplacement_km: 'Indemnités kilométriques',
  hotel_repas: 'Hôtel & Repas mission',
  huissier_commissaire: 'Commissaire de justice (Débours)',
  timbre_fiscal_greffe: 'Greffe / Droit de timbre (Débours)',
  traduction_technique: 'Traduction technique',
  sapiteur_constat: 'Constat / Sapiteur technique',
};

export const PERSONAS: Array<{
  id: UserPersonaId;
  lawyerId: string;
  label: string;
  subtitle: string;
  office: OfficeId | 'all';
}> = [
  {
    id: 'etienne_boyer',
    lawyerId: 'law_boyer',
    label: 'Me Étienne Boyer',
    subtitle: 'Associé Fondateur · Transports & Risques Ind.',
    office: 'all',
  },
  {
    id: 'leslie_marien',
    lawyerId: 'law_marien',
    label: 'Me Leslie Marien',
    subtitle: 'Associée · Assurances & Réassurance',
    office: 'paris',
  },
  {
    id: 'baptiste_delrue',
    lawyerId: 'law_b_delrue',
    label: 'Me Baptiste Delrue',
    subtitle: 'Associé · Construction & FIE',
    office: 'larochelle',
  },
  {
    id: 'thibaut_magnier',
    lawyerId: 'law_magnier',
    label: 'Me Thibaut Magnier',
    subtitle: 'Collaborateur · Paris',
    office: 'paris',
  },
  {
    id: 'direction_financiere',
    lawyerId: 'law_finance',
    label: 'Direction Financière',
    subtitle: 'Facturation, CARPA & TVA Multi-bureaux',
    office: 'all',
  },
];
