import React, { useEffect, useState } from 'react';
import { CabinetProvider, useCabinet } from './app/store';
import { AppShell } from './components/AppShell';
import { CommandPalette } from './components/CommandPalette';
import { CreateDossierModal } from './components/CreateDossierModal';
import { DemoGuideModal } from './components/DemoGuideModal';
import { QuickLogModal } from './components/QuickLogModal';
import { CopilotDrawer } from './features/ai/CopilotDrawer';
import { AgendaView } from './views/AgendaView';
import { BillingView } from './views/BillingView';
import { CockpitView } from './views/CockpitView';
import { DossierDetailView } from './views/DossierDetailView';
import { DossiersView } from './views/DossiersView';
import { FinanceView } from './views/FinanceView';
import { TimesheetView } from './views/TimesheetView';

const AppContent: React.FC = () => {
  const { activeTab, selectedDossierId, closeDossier } = useCabinet();

  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isQuickLogOpen, setIsQuickLogOpen] = useState(false);
  const [quickLogTab, setQuickLogTab] = useState<'time' | 'expense' | 'event'>('time');
  const [quickLogDossierId, setQuickLogDossierId] = useState<string | undefined>(undefined);
  const [isCreateDossierOpen, setIsCreateDossierOpen] = useState(false);
  const [isCopilotOpen, setIsCopilotOpen] = useState(false);
  const [isDemoGuideOpen, setIsDemoGuideOpen] = useState(false);

  // Scroll smoothly to top on view change
  useEffect(() => {
    try {
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch {
      // Ignore in test environments
    }
  }, [activeTab, selectedDossierId]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setIsPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openQuickLog = (tab: 'time' | 'expense' | 'event' = 'time', dossierId?: string) => {
    setQuickLogTab(tab);
    setQuickLogDossierId(dossierId);
    setIsQuickLogOpen(true);
  };

  return (
    <AppShell
      onOpenCommandPalette={() => setIsPaletteOpen(true)}
      onOpenQuickLog={(t) => openQuickLog(t)}
      onOpenCopilot={() => setIsCopilotOpen(true)}
      onOpenDemoGuide={() => setIsDemoGuideOpen(true)}
    >
      {activeTab === 'cockpit' && (
        <CockpitView
          onOpenCreateDossier={() => setIsCreateDossierOpen(true)}
          onOpenCopilot={() => setIsCopilotOpen(true)}
        />
      )}

      {activeTab === 'dossiers' && !selectedDossierId && (
        <DossiersView onOpenCreateDossier={() => setIsCreateDossierOpen(true)} />
      )}

      {activeTab === 'dossiers' && selectedDossierId && (
        <DossierDetailView
          onBack={closeDossier}
          onOpenQuickLog={(tab, dosId) => openQuickLog(tab, dosId)}
          onOpenCopilot={() => setIsCopilotOpen(true)}
        />
      )}

      {activeTab === 'timesheet' && (
        <TimesheetView onOpenQuickLog={(t) => openQuickLog(t)} />
      )}

      {activeTab === 'billing' && <BillingView />}

      {activeTab === 'finance' && (
        <FinanceView onOpenQuickLog={(t) => openQuickLog(t)} />
      )}

      {activeTab === 'agenda' && <AgendaView />}

      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
      />

      <QuickLogModal
        isOpen={isQuickLogOpen}
        initialTab={quickLogTab}
        defaultDossierId={quickLogDossierId}
        onClose={() => setIsQuickLogOpen(false)}
      />

      <CreateDossierModal
        isOpen={isCreateDossierOpen}
        onClose={() => setIsCreateDossierOpen(false)}
      />

      <CopilotDrawer
        isOpen={isCopilotOpen}
        onClose={() => setIsCopilotOpen(false)}
      />

      <DemoGuideModal
        isOpen={isDemoGuideOpen}
        onClose={() => setIsDemoGuideOpen(false)}
        onOpenCopilot={() => setIsCopilotOpen(true)}
        onOpenCreateDossier={() => setIsCreateDossierOpen(true)}
      />
    </AppShell>
  );
};

export function App() {
  return (
    <CabinetProvider>
      <AppContent />
    </CabinetProvider>
  );
}

export default App;
