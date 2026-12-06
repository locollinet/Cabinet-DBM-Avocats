import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  buildCreditNote,
  buildInvoicesWithCoInsurance,
  KM_RATE_EUR,
  roundCents,
  STANDARD_VAT_RATE,
} from '../domain/legalRules';
import { createInitialCabinetState } from '../domain/seed';
import {
  PERSONAS,
  type ActiveTimerState,
  type CabinetState,
  type CarpaMovement,
  type CoInsurerShare,
  type Dossier,
  type DossierPiece,
  type ExpenseItem,
  type OfficeId,
  type ProceduralEvent,
  type TimeCategory,
  type TimeEntry,
  type UserPersonaId,
} from '../domain/types';
import {
  getFirebaseServices,
  isFirebaseConfigured,
  signInWithCabinetGoogle,
  signOutCabinet,
} from '../infra/firebase';
import {
  loadCabinetStateFromFirestore,
  pushCabinetStateToFirestore,
  subscribeCabinetStateFromFirestore,
} from '../infra/firestoreSync';

const STORAGE_KEY = 'dbm_cabinet_state_v1';

export type NavTabId =
  | 'cockpit'
  | 'dossiers'
  | 'timesheet'
  | 'billing'
  | 'finance'
  | 'agenda';

export interface FlashToastState {
  id: string;
  message: string;
  undoEntryId?: string;
}

interface CabinetContextValue {
  state: CabinetState;
  personaId: UserPersonaId;
  setPersonaId: (id: UserPersonaId) => void;
  currentLawyerId: string;
  officeFilter: OfficeId | 'all';
  setOfficeFilter: (office: OfficeId | 'all') => void;
  activeTab: NavTabId;
  setActiveTab: (tab: NavTabId) => void;
  selectedDossierId: string | null;
  openDossier: (dossierId: string, initialVolet?: DossierVolet) => void;
  closeDossier: () => void;
  selectedDossierVolet: DossierVolet;
  setSelectedDossierVolet: (v: DossierVolet) => void;
  activeTimer: ActiveTimerState;
  startTimerForDossier: (dossierId: string, category?: TimeCategory, description?: string) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  stopAndSaveTimer: () => TimeEntry | null;
  discardTimer: () => void;
  flashToast: FlashToastState | null;
  dismissToast: () => void;
  undoLastFlashTime: () => void;
  // Mutations
  createDossier: (payload: Omit<Dossier, 'id' | 'code' | 'openedAt' | 'stakeHistory'>) => Dossier;
  updateDossier: (
    dossierId: string,
    patch: Partial<Omit<Dossier, 'id' | 'code' | 'openedAt' | 'stakeHistory'>>,
    stakeChangeNote?: string
  ) => Dossier | null;
  togglePinDossier: (dossierId: string) => void;
  updateDossierStake: (dossierId: string, amountHT: number, note: string) => void;
  addTimeEntry: (
    payload: Omit<TimeEntry, 'id' | 'createdAt' | 'dossierCode' | 'hourlyRateHT' | 'billingStatus'> & {
      hourlyRateHT?: number;
      billingStatus?: TimeEntry['billingStatus'];
      isFlashToast?: boolean;
    }
  ) => TimeEntry;
  addTimeEntriesBatch: (
    items: Array<{
      dossierId: string;
      lawyerId?: string;
      date: string;
      category: TimeCategory;
      hours: number;
      description: string;
    }>
  ) => TimeEntry[];
  deleteTimeEntry: (id: string) => void;
  addExpense: (
    payload: Omit<ExpenseItem, 'id' | 'dossierCode' | 'vatRate' | 'vatAmount' | 'totalTTC' | 'billingStatus'>
  ) => ExpenseItem;
  attachExpenseReceipt: (expenseId: string, receiptName: string) => void;
  addProceduralEvent: (payload: Omit<ProceduralEvent, 'id' | 'dossierCode' | 'status'>) => ProceduralEvent;
  addQuickLogBatch: (payload: {
    timeEntries?: Array<{
      dossierId: string;
      lawyerId: string;
      date: string;
      category: TimeCategory;
      hours: number;
      description: string;
    }>;
    expenses?: Array<
      Omit<ExpenseItem, 'id' | 'dossierCode' | 'vatRate' | 'vatAmount' | 'totalTTC' | 'billingStatus'>
    >;
    events?: Array<Omit<ProceduralEvent, 'id' | 'dossierCode' | 'status'>>;
  }) => {
    timeEntries: TimeEntry[];
    expenses: ExpenseItem[];
    events: ProceduralEvent[];
  };
  toggleProceduralEventStatus: (eventId: string) => void;
  addPiece: (payload: Omit<DossierPiece, 'id' | 'number'>) => DossierPiece;
  togglePieceCommunicated: (pieceId: string) => void;
  addCarpaMovement: (payload: Omit<CarpaMovement, 'id' | 'dossierCode'>) => CarpaMovement;
  emitInvoices: (params: {
    dossierId: string;
    timeEntryIds: string[];
    expenseIds: string[];
    subject: string;
    issueDate: string;
    dueDate: string;
    provisionDeducted?: number;
    splitCoInsurance: boolean;
    customCoInsurers?: CoInsurerShare[];
  }) => ReturnType<typeof buildInvoicesWithCoInsurance>;
  markInvoicePaid: (invoiceId: string, paidDate: string, paymentMethod: string) => void;
  emitCreditNote: (invoiceId: string, reason: string, issueDate: string) => void;
  resetDemoData: () => void;
  // Cloud status
  cloudEnabled: boolean;
  cloudUser: User | null;
  cloudSyncStatus: 'local' | 'syncing' | 'synced' | 'error';
  signInCloud: () => Promise<void>;
  signOutCloud: () => Promise<void>;
}

export type DossierVolet = 'synthese' | 'procedure' | 'diligences' | 'frais_carpa' | 'pieces' | 'ecrits';

const CabinetContext = createContext<CabinetContextValue | null>(null);

function loadPersistedState(): CabinetState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CabinetState;
      if (parsed && Array.isArray(parsed.dossiers) && parsed.dossiers.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean seed
  }
  return createInitialCabinetState();
}

export const CabinetProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<CabinetState>(() => loadPersistedState());
  const [personaId, setPersonaId] = useState<UserPersonaId>('etienne_boyer');
  const [officeFilter, setOfficeFilter] = useState<OfficeId | 'all'>('all');
  const [activeTab, setActiveTab] = useState<NavTabId>('cockpit');
  const [selectedDossierId, setSelectedDossierId] = useState<string | null>(null);
  const [selectedDossierVolet, setSelectedDossierVolet] = useState<DossierVolet>('synthese');
  const [flashToast, setFlashToast] = useState<FlashToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'error'>(
    isFirebaseConfigured() ? 'synced' : 'local'
  );
  const skipNextCloudPushRef = useRef(false);

  const [activeTimer, setActiveTimer] = useState<ActiveTimerState>({
    dossierId: state.dossiers[0]?.id || 'dos_001',
    category: 'etude_dossier',
    description: '',
    startedAtMs: null,
    accumulatedSeconds: 0,
    running: false,
  });

  const currentPersona = useMemo(
    () => PERSONAS.find((p) => p.id === personaId) || PERSONAS[0],
    [personaId]
  );

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  // Optional Firebase Auth + Firestore Realtime Sync
  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) return;
    let unsubDoc: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(services.auth, async (user) => {
      setCloudUser(user);
      if (unsubDoc) {
        unsubDoc();
        unsubDoc = null;
      }
      if (!user) {
        setCloudSyncStatus('local');
        return;
      }
      try {
        setCloudSyncStatus('syncing');
        const cloudState = await loadCabinetStateFromFirestore();
        if (cloudState) {
          skipNextCloudPushRef.current = true;
          setState(cloudState);
        } else {
          await pushCabinetStateToFirestore(state);
        }
        setCloudSyncStatus('synced');
        unsubDoc = subscribeCabinetStateFromFirestore((remote: CabinetState) => {
          skipNextCloudPushRef.current = true;
          setState(remote);
        });
      } catch {
        setCloudSyncStatus('error');
      }
    });

    return () => {
      unsubAuth();
      if (unsubDoc) unsubDoc();
    };
  }, []);

  useEffect(() => {
    if (!cloudUser) return;
    if (skipNextCloudPushRef.current) {
      skipNextCloudPushRef.current = false;
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        setCloudSyncStatus('syncing');
        await pushCabinetStateToFirestore(state);
        setCloudSyncStatus('synced');
      } catch {
        setCloudSyncStatus('error');
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [state, cloudUser]);

  const showToast = (message: string, undoEntryId?: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setFlashToast({ id: String(Date.now()), message, undoEntryId });
    toastTimerRef.current = window.setTimeout(() => {
      setFlashToast(null);
      toastTimerRef.current = null;
    }, 6500);
  };

  const dismissToast = () => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setFlashToast(null);
  };

  const openDossier = (dossierId: string, initialVolet: DossierVolet = 'synthese') => {
    setSelectedDossierId(dossierId);
    setSelectedDossierVolet(initialVolet);
    setActiveTab('dossiers');
  };

  const closeDossier = () => {
    setSelectedDossierId(null);
    setActiveTab('dossiers');
  };

  const startTimerForDossier = (
    dossierId: string,
    category: TimeCategory = 'etude_dossier',
    description = ''
  ) => {
    setActiveTimer({
      dossierId,
      category,
      description,
      startedAtMs: Date.now(),
      accumulatedSeconds: 0,
      running: true,
    });
  };

  const pauseTimer = () => {
    setActiveTimer((prev) => {
      if (!prev.running || !prev.startedAtMs) return prev;
      const delta = Math.max(0, Math.floor((Date.now() - prev.startedAtMs) / 1000));
      return {
        ...prev,
        accumulatedSeconds: prev.accumulatedSeconds + delta,
        startedAtMs: null,
        running: false,
      };
    });
  };

  const resumeTimer = () => {
    setActiveTimer((prev) => {
      if (prev.running) return prev;
      return { ...prev, startedAtMs: Date.now(), running: true };
    });
  };

  const discardTimer = () => {
    setActiveTimer((prev) => ({
      ...prev,
      startedAtMs: null,
      accumulatedSeconds: 0,
      running: false,
      description: '',
    }));
  };

  const getRateForLawyer = (lawyerId: string, dossier?: Dossier): number => {
    if (dossier?.hourlyRateOverride) return dossier.hourlyRateOverride;
    const lawyer = state.lawyers.find((l) => l.id === lawyerId);
    return lawyer && lawyer.hourlyRateHT > 0 ? lawyer.hourlyRateHT : 390;
  };

  const createDossier: CabinetContextValue['createDossier'] = (payload) => {
    const seq = state.dossiers.length + 1;
    const code = `DBM-26-${String(seq).padStart(3, '0')}`;
    const today = new Date().toISOString().slice(0, 10);
    const created: Dossier = {
      ...payload,
      id: `dos_${Date.now()}`,
      code,
      openedAt: today,
      stakeHistory: [
        {
          id: `sh_${Date.now()}`,
          date: today,
          amountHT: payload.stakeHT,
          note: 'Enjeu estimé à l’ouverture du dossier',
        },
      ],
    };
    setState((prev) => ({
      ...prev,
      dossiers: [created, ...prev.dossiers],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Dossier ${code} ouvert avec succès`);
    return created;
  };

  const updateDossier: CabinetContextValue['updateDossier'] = (
    dossierId,
    patch,
    stakeChangeNote
  ) => {
    const existing = state.dossiers.find((d) => d.id === dossierId);
    if (!existing) return null;
    const today = new Date().toISOString().slice(0, 10);
    const nextStake =
      typeof patch.stakeHT === 'number' && !Number.isNaN(patch.stakeHT)
        ? patch.stakeHT
        : existing.stakeHT;
    const stakeChanged = nextStake !== existing.stakeHT;

    const updated: Dossier = {
      ...existing,
      ...patch,
      stakeHT: nextStake,
      stakeHistory: stakeChanged
        ? [
            ...existing.stakeHistory,
            {
              id: `sh_${Date.now()}`,
              date: today,
              amountHT: nextStake,
              note: stakeChangeNote?.trim() || 'Mise à jour de l’enjeu sur la fiche dossier',
            },
          ]
        : existing.stakeHistory,
    };

    setState((prev) => ({
      ...prev,
      dossiers: prev.dossiers.map((d) => (d.id === dossierId ? updated : d)),
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Dossier ${existing.code} mis à jour`);
    return updated;
  };

  const togglePinDossier = (dossierId: string) => {
    setState((prev) => ({
      ...prev,
      dossiers: prev.dossiers.map((d) =>
        d.id === dossierId ? { ...d, isPinned: !d.isPinned } : d
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));
  };

  const updateDossierStake = (dossierId: string, amountHT: number, note: string) => {
    const today = new Date().toISOString().slice(0, 10);
    setState((prev) => ({
      ...prev,
      dossiers: prev.dossiers.map((d) =>
        d.id === dossierId
          ? {
              ...d,
              stakeHT: amountHT,
              stakeHistory: [
                ...d.stakeHistory,
                { id: `sh_${Date.now()}`, date: today, amountHT, note },
              ],
            }
          : d
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));
  };

  const addTimeEntry: CabinetContextValue['addTimeEntry'] = (payload) => {
    const dossier = state.dossiers.find((d) => d.id === payload.dossierId);
    const rate = payload.hourlyRateHT ?? getRateForLawyer(payload.lawyerId, dossier);
    const entry: TimeEntry = {
      id: `te_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dossierId: payload.dossierId,
      dossierCode: dossier?.code || 'DBM',
      lawyerId: payload.lawyerId,
      date: payload.date,
      category: payload.category,
      hours: roundCents(payload.hours),
      hourlyRateHT: rate,
      description: payload.description,
      billingStatus: payload.billingStatus || 'a_facturer',
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      timeEntries: [entry, ...prev.timeEntries],
      lastUpdatedAt: new Date().toISOString(),
    }));
    if (payload.isFlashToast) {
      showToast(
        `${entry.hours}h pointées sur ${entry.dossierCode} (${roundCents(entry.hours * rate)} € HT)`,
        entry.id
      );
    }
    return entry;
  };

  const addTimeEntriesBatch: CabinetContextValue['addTimeEntriesBatch'] = (items) => {
    const createdList: TimeEntry[] = items.map((item, idx) => {
      const dossier = state.dossiers.find((d) => d.id === item.dossierId);
      const lawyerId = item.lawyerId || currentPersona.lawyerId;
      const effectiveLawyerId =
        lawyerId === 'law_finance' ? dossier?.leadPartnerId || 'law_boyer' : lawyerId;
      const rate = getRateForLawyer(effectiveLawyerId, dossier);
      return {
        id: `te_${Date.now()}_${idx}`,
        dossierId: item.dossierId,
        dossierCode: dossier?.code || 'DBM',
        lawyerId: effectiveLawyerId,
        date: item.date,
        category: item.category,
        hours: roundCents(item.hours),
        hourlyRateHT: rate,
        description: item.description,
        billingStatus: 'a_facturer',
        createdAt: new Date().toISOString(),
      };
    });

    setState((prev) => ({
      ...prev,
      timeEntries: [...createdList, ...prev.timeEntries],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`${createdList.length} diligence${createdList.length > 1 ? 's' : ''} enregistrée${createdList.length > 1 ? 's' : ''}`);
    return createdList;
  };

  const deleteTimeEntry = (id: string) => {
    setState((prev) => ({
      ...prev,
      timeEntries: prev.timeEntries.filter((t) => t.id !== id),
      lastUpdatedAt: new Date().toISOString(),
    }));
  };

  const undoLastFlashTime = () => {
    if (!flashToast?.undoEntryId) return;
    deleteTimeEntry(flashToast.undoEntryId);
    dismissToast();
  };

  const stopAndSaveTimer = (): TimeEntry | null => {
    const totalSeconds =
      activeTimer.accumulatedSeconds +
      (activeTimer.running && activeTimer.startedAtMs
        ? Math.floor((Date.now() - activeTimer.startedAtMs) / 1000)
        : 0);
    // Minimum 0.25h (15 min = 1 unité cabinet) dès que le chrono a tourné
    const rawHours = Math.max(0.25, Math.round((totalSeconds / 3600) * 4) / 4);
    const lawyerId =
      currentPersona.lawyerId === 'law_finance' ? 'law_boyer' : currentPersona.lawyerId;
    const saved = addTimeEntry({
      dossierId: activeTimer.dossierId,
      lawyerId,
      date: new Date().toISOString().slice(0, 10),
      category: activeTimer.category,
      hours: rawHours,
      description:
        activeTimer.description.trim() ||
        'Diligence chronométrée en direct depuis la barre cabinet',
      isFlashToast: true,
    });
    discardTimer();
    return saved;
  };

  const addExpense: CabinetContextValue['addExpense'] = (payload) => {
    const dossier = state.dossiers.find((d) => d.id === payload.dossierId);
    const isDebours = payload.kind === 'debours_exonere_tva';
    const vatRate = isDebours ? 0 : STANDARD_VAT_RATE;
    const computedAmountHT =
      payload.category === 'deplacement_km' && payload.kilometers
        ? roundCents(payload.kilometers * KM_RATE_EUR)
        : roundCents(payload.amountHT);
    const vatAmount = isDebours ? 0 : roundCents(computedAmountHT * vatRate);
    const totalTTC = roundCents(computedAmountHT + vatAmount);

    const created: ExpenseItem = {
      ...payload,
      id: `exp_${Date.now()}`,
      dossierCode: dossier?.code || 'DBM',
      amountHT: computedAmountHT,
      vatRate,
      vatAmount,
      totalTTC,
      billingStatus: 'a_facturer',
    };
    setState((prev) => ({
      ...prev,
      expenses: [created, ...prev.expenses],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`${isDebours ? 'Débours' : 'Frais'} enregistré (${roundCents(totalTTC)} € TTC)`);
    return created;
  };

  const attachExpenseReceipt = (expenseId: string, receiptName: string) => {
    setState((prev) => ({
      ...prev,
      expenses: prev.expenses.map((e) =>
        e.id === expenseId ? { ...e, hasReceipt: true, receiptName } : e
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Justificatif rattaché : ${receiptName}`);
  };

  const addProceduralEvent: CabinetContextValue['addProceduralEvent'] = (payload) => {
    const dossier = state.dossiers.find((d) => d.id === payload.dossierId);
    const created: ProceduralEvent = {
      ...payload,
      id: `ev_${Date.now()}`,
      dossierCode: dossier?.code || 'DBM',
      status: 'a_faire',
    };
    setState((prev) => ({
      ...prev,
      events: [created, ...prev.events],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Échéance ajoutée sur ${created.dossierCode}`);
    return created;
  };

  const addQuickLogBatch: CabinetContextValue['addQuickLogBatch'] = ({
    timeEntries: rawTimes = [],
    expenses: rawExpenses = [],
    events: rawEvents = [],
  }) => {
    const now = Date.now();
    const createdTimes: TimeEntry[] = rawTimes.map((item, idx) => {
      const dossier = state.dossiers.find((d) => d.id === item.dossierId);
      const effectiveLawyerId =
        item.lawyerId === 'law_finance' ? dossier?.leadPartnerId || 'law_boyer' : item.lawyerId;
      const rate = getRateForLawyer(effectiveLawyerId, dossier);
      return {
        id: `te_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        dossierId: item.dossierId,
        dossierCode: dossier?.code || 'DBM',
        lawyerId: effectiveLawyerId,
        date: item.date,
        category: item.category,
        hours: roundCents(item.hours),
        hourlyRateHT: rate,
        description: item.description,
        billingStatus: 'a_facturer',
        createdAt: new Date().toISOString(),
      };
    });

    const createdExpenses: ExpenseItem[] = rawExpenses.map((item, idx) => {
      const dossier = state.dossiers.find((d) => d.id === item.dossierId);
      const isDebours = item.kind === 'debours_exonere_tva';
      const vatRate = isDebours ? 0 : STANDARD_VAT_RATE;
      const computedAmountHT =
        item.category === 'deplacement_km' && item.kilometers
          ? roundCents(item.kilometers * KM_RATE_EUR)
          : roundCents(item.amountHT);
      const vatAmount = isDebours ? 0 : roundCents(computedAmountHT * vatRate);
      const totalTTC = roundCents(computedAmountHT + vatAmount);
      return {
        ...item,
        id: `exp_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        dossierCode: dossier?.code || 'DBM',
        amountHT: computedAmountHT,
        vatRate,
        vatAmount,
        totalTTC,
        billingStatus: 'a_facturer',
      };
    });

    const createdEvents: ProceduralEvent[] = rawEvents.map((item, idx) => {
      const dossier = state.dossiers.find((d) => d.id === item.dossierId);
      return {
        ...item,
        id: `ev_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        dossierCode: dossier?.code || 'DBM',
        status: 'a_faire',
      };
    });

    if (createdTimes.length > 0 || createdExpenses.length > 0 || createdEvents.length > 0) {
      setState((prev) => ({
        ...prev,
        timeEntries: [...createdTimes, ...prev.timeEntries],
        expenses: [...createdExpenses, ...prev.expenses],
        events: [...createdEvents, ...prev.events],
        lastUpdatedAt: new Date().toISOString(),
      }));

      const summaryParts: string[] = [];
      if (createdTimes.length > 0) {
        const totalH = roundCents(createdTimes.reduce((s, t) => s + t.hours, 0));
        summaryParts.push(
          `${createdTimes.length} temps (${totalH}h)`
        );
      }
      if (createdExpenses.length > 0) {
        const totalExpTTC = roundCents(createdExpenses.reduce((s, e) => s + e.totalTTC, 0));
        summaryParts.push(
          `${createdExpenses.length} frais/débours (${totalExpTTC} € TTC)`
        );
      }
      if (createdEvents.length > 0) {
        summaryParts.push(
          `${createdEvents.length} échéance${createdEvents.length > 1 ? 's' : ''}`
        );
      }
      showToast(`Saisie enregistrée : ${summaryParts.join(' · ')}`);
    }

    return {
      timeEntries: createdTimes,
      expenses: createdExpenses,
      events: createdEvents,
    };
  };

  const toggleProceduralEventStatus = (eventId: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId
          ? { ...e, status: e.status === 'a_faire' ? 'signifie_termine' : 'a_faire' }
          : e
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));
  };

  const addPiece: CabinetContextValue['addPiece'] = (payload) => {
    const existingForDossier = state.pieces.filter((p) => p.dossierId === payload.dossierId);
    const nextNum =
      existingForDossier.reduce((max, p) => Math.max(max, p.number), 0) + 1;
    const created: DossierPiece = {
      ...payload,
      id: `pc_${Date.now()}`,
      number: nextNum,
    };
    setState((prev) => ({
      ...prev,
      pieces: [...prev.pieces, created],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Pièce n°${nextNum} ajoutée au bordereau`);
    return created;
  };

  const togglePieceCommunicated = (pieceId: string) => {
    const today = new Date().toISOString().slice(0, 10);
    setState((prev) => ({
      ...prev,
      pieces: prev.pieces.map((p) =>
        p.id === pieceId
          ? {
              ...p,
              communicatedRPVA: !p.communicatedRPVA,
              communicatedAt: !p.communicatedRPVA ? today : undefined,
            }
          : p
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));
  };

  const addCarpaMovement: CabinetContextValue['addCarpaMovement'] = (payload) => {
    const dossier = state.dossiers.find((d) => d.id === payload.dossierId);
    const created: CarpaMovement = {
      ...payload,
      id: `carpa_${Date.now()}`,
      dossierCode: dossier?.code || 'DBM',
    };
    setState((prev) => ({
      ...prev,
      carpaMovements: [created, ...prev.carpaMovements],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Mouvement CARPA enregistré (${created.carpaReference})`);
    return created;
  };

  const emitInvoices: CabinetContextValue['emitInvoices'] = (params) => {
    const dossier = state.dossiers.find((d) => d.id === params.dossierId);
    if (!dossier) throw new Error('Dossier introuvable');
    const selectedTime = state.timeEntries.filter((t) => params.timeEntryIds.includes(t.id));
    const selectedExp = state.expenses.filter((e) => params.expenseIds.includes(e.id));

    const newInvoices = buildInvoicesWithCoInsurance({
      dossier,
      existingInvoices: state.invoices,
      timeEntries: selectedTime,
      expenses: selectedExp,
      subject: params.subject,
      issueDate: params.issueDate,
      dueDate: params.dueDate,
      provisionDeducted: params.provisionDeducted,
      splitCoInsurance: params.splitCoInsurance,
      customCoInsurers: params.customCoInsurers,
    });

    const primaryInvId = newInvoices[0].id;
    const billedTimeSet = new Set(selectedTime.filter((t) => t.billingStatus === 'a_facturer').map((t) => t.id));
    const billedExpSet = new Set(selectedExp.filter((e) => e.billingStatus === 'a_facturer').map((e) => e.id));

    setState((prev) => ({
      ...prev,
      invoices: [...newInvoices, ...prev.invoices],
      timeEntries: prev.timeEntries.map((t) =>
        billedTimeSet.has(t.id) ? { ...t, billingStatus: 'facture', invoiceId: primaryInvId } : t
      ),
      expenses: prev.expenses.map((e) =>
        billedExpSet.has(e.id) ? { ...e, billingStatus: 'facture', invoiceId: primaryInvId } : e
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));

    showToast(
      newInvoices.length > 1
        ? `${newInvoices.length} notes d’honoraires co-assurance émises (${newInvoices.map((i) => i.invoiceNumber).join(', ')})`
        : `Note d’honoraires ${newInvoices[0].invoiceNumber} émise`
    );
    return newInvoices;
  };

  const markInvoicePaid = (invoiceId: string, paidDate: string, paymentMethod: string) => {
    setState((prev) => ({
      ...prev,
      invoices: prev.invoices.map((i) =>
        i.id === invoiceId ? { ...i, status: 'payee', paidDate, paymentMethod } : i
      ),
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast('Règlement enregistré');
  };

  const emitCreditNote = (invoiceId: string, reason: string, issueDate: string) => {
    const target = state.invoices.find((i) => i.id === invoiceId);
    if (!target) throw new Error('Facture introuvable');
    const av = buildCreditNote(target, state.invoices, reason, issueDate);
    setState((prev) => ({
      ...prev,
      invoices: [
        av,
        ...prev.invoices.map((i) =>
          i.id === invoiceId ? { ...i, status: 'annulee_par_avoir' as const } : i
        ),
      ],
      lastUpdatedAt: new Date().toISOString(),
    }));
    showToast(`Avoir ${av.invoiceNumber} émis`);
  };

  const resetDemoData = () => {
    const fresh = createInitialCabinetState();
    setState(fresh);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    showToast('Jeu de données de démonstration DBM réinitialisé');
  };

  const signInCloud = async () => {
    await signInWithCabinetGoogle();
  };

  const signOutCloud = async () => {
    await signOutCabinet();
  };

  return (
    <CabinetContext.Provider
      value={{
        state,
        personaId,
        setPersonaId,
        currentLawyerId: currentPersona.lawyerId,
        officeFilter,
        setOfficeFilter,
        activeTab,
        setActiveTab,
        selectedDossierId,
        openDossier,
        closeDossier,
        selectedDossierVolet,
        setSelectedDossierVolet,
        activeTimer,
        startTimerForDossier,
        pauseTimer,
        resumeTimer,
        stopAndSaveTimer,
        discardTimer,
        flashToast,
        dismissToast,
        undoLastFlashTime,
        createDossier,
        updateDossier,
        togglePinDossier,
        updateDossierStake,
        addTimeEntry,
        addTimeEntriesBatch,
        deleteTimeEntry,
        addExpense,
        attachExpenseReceipt,
        addProceduralEvent,
        addQuickLogBatch,
        toggleProceduralEventStatus,
        addPiece,
        togglePieceCommunicated,
        addCarpaMovement,
        emitInvoices,
        markInvoicePaid,
        emitCreditNote,
        resetDemoData,
        cloudEnabled: isFirebaseConfigured(),
        cloudUser,
        cloudSyncStatus,
        signInCloud,
        signOutCloud,
      }}
    >
      {children}
    </CabinetContext.Provider>
  );
};

export function useCabinet(): CabinetContextValue {
  const ctx = useContext(CabinetContext);
  if (!ctx) throw new Error('useCabinet doit être utilisé dans <CabinetProvider>.');
  return ctx;
}
