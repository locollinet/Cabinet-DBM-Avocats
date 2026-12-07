import type {
  CabinetState,
  ExpenseCategory,
  ExpenseKind,
  OfficeId,
  TimeCategory,
} from '../../domain/types.ts';

export const ASSISTANT_TOOL_NAMES = [
  'inspect_dossiers',
  'inspect_pieces',
  'inspect_team_and_offices',
  'inspect_invoices_and_payments',
  'check_deadlines_and_prescriptions',
  'run_conflict_check',
  'inspect_billing_and_wip',
  'inspect_carpa_and_expenses',
  'prepare_time_entries',
  'draft_legal_document',
] as const;

export type AssistantToolName = (typeof ASSISTANT_TOOL_NAMES)[number];

export interface CopilotTimeActionCard {
  id: string;
  actionType: 'time_entry';
  dossierId: string;
  dossierCode: string;
  dossierTitle: string;
  hours: number;
  category: TimeCategory;
  date: string;
  description: string;
  estimatedHT: number;
  status: 'pending' | 'committed' | 'cancelled';
}

export interface CopilotExpenseActionCard {
  id: string;
  actionType: 'expense';
  dossierId: string;
  dossierCode: string;
  kind: ExpenseKind;
  category: ExpenseCategory;
  supplier: string;
  label: string;
  amountHT: number;
  date: string;
  status: 'pending' | 'committed' | 'cancelled';
}

export type CopilotActionCard = CopilotTimeActionCard | CopilotExpenseActionCard;

export interface CopilotDraftDocument {
  id: string;
  title: string;
  dossierId: string;
  dossierCode: string;
  documentKind:
    | 'note_provisionnement'
    | 'dire_expert'
    | 'courrier_confrere'
    | 'synthese_dossier'
    | 'relance_impaye'
    | 'email_client';
  content: string;
}

export interface CopilotCardMetric {
  label: string;
  value: string;
  tone?: 'navy' | 'gold' | 'green' | 'amber' | 'red';
  dossierId?: string;
}

export interface CopilotResponsePayload {
  mode: 'gemini' | 'offline';
  modelUsed?: string;
  text: string;
  metrics?: CopilotCardMetric[];
  actionCards?: CopilotActionCard[];
  draftDocument?: CopilotDraftDocument;
  suggestedFollowUps?: string[];
}

export interface CopilotServerErrorPayload {
  kind: 'error';
  status: number;
  code: string;
  error: string;
  retryable?: boolean;
}

export interface CopilotApiRequest {
  prompt: string;
  state: CabinetState;
  activeTab: string;
  selectedDossierId: string | null;
  officeFilter: OfficeId | 'all';
  currentLawyerId: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
}
