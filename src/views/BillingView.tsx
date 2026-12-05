import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileWarning,
  Layers,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { useCabinet } from '../app/store';
import {
  computeInvoiceBreakdown,
  formatEur,
  formatHours,
  getNextInvoiceNumber,
  roundCents,
} from '../domain/legalRules';
import { OFFICE_SHORT_LABELS, TIME_CATEGORY_LABELS } from '../domain/types';
import { generateInvoiceDocxBlob, triggerBlobDownload } from '../infra/docxExport';

export const BillingView: React.FC = () => {
  const {
    state,
    officeFilter,
    emitInvoices,
    markInvoicePaid,
    emitCreditNote,
    openDossier,
  } = useCabinet();

  const visibleDossiers = useMemo(
    () =>
      state.dossiers.filter((d) => officeFilter === 'all' || d.office === officeFilter),
    [state.dossiers, officeFilter]
  );

  const [selectedDossierId, setSelectedDossierId] = useState<string>(
    visibleDossiers[0]?.id || state.dossiers[0]?.id || ''
  );

  const dossier = useMemo(
    () => state.dossiers.find((d) => d.id === selectedDossierId) || visibleDossiers[0],
    [state.dossiers, selectedDossierId, visibleDossiers]
  );

  const unbilledTime = useMemo(
    () =>
      state.timeEntries.filter(
        (t) => t.dossierId === dossier?.id && t.billingStatus === 'a_facturer'
      ),
    [state.timeEntries, dossier]
  );
  const unbilledExpenses = useMemo(
    () =>
      state.expenses.filter(
        (e) => e.dossierId === dossier?.id && e.billingStatus === 'a_facturer'
      ),
    [state.expenses, dossier]
  );

  const [selectedTimeIds, setSelectedTimeIds] = useState<string[]>([]);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [provision, setProvision] = useState('0');
  const [splitCoInsurance, setSplitCoInsurance] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [creditTargetId, setCreditTargetId] = useState<string | null>(null);
  const [creditReason, setCreditReason] = useState('');

  useEffect(() => {
    setSelectedTimeIds(unbilledTime.map((t) => t.id));
    setSelectedExpenseIds(unbilledExpenses.map((e) => e.id));
    setSplitCoInsurance(Boolean(dossier && dossier.coInsurers.length >= 2));
    setSubject(
      dossier
        ? `Honoraires & débours — ${dossier.proceduralStage}`
        : 'Note d’honoraires et de débours'
    );
    setErrorMsg(null);
  }, [dossier?.id, unbilledTime.length, unbilledExpenses.length]);

  const preview = useMemo(() => {
    const tList = unbilledTime.filter((t) => selectedTimeIds.includes(t.id));
    const eList = unbilledExpenses.filter((e) => selectedExpenseIds.includes(e.id));
    return computeInvoiceBreakdown({
      timeEntries: tList,
      expenses: eList,
      provisionDeducted: parseFloat(provision) || 0,
    });
  }, [unbilledTime, unbilledExpenses, selectedTimeIds, selectedExpenseIds, provision]);

  const nextNumber = useMemo(() => getNextInvoiceNumber(state.invoices), [state.invoices]);

  const handleEmit = () => {
    if (!dossier) return;
    setErrorMsg(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const due = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
      emitInvoices({
        dossierId: dossier.id,
        timeEntryIds: selectedTimeIds,
        expenseIds: selectedExpenseIds,
        subject: subject.trim() || `Note d’honoraires — ${dossier.code}`,
        issueDate: today,
        dueDate: due,
        provisionDeducted: parseFloat(provision) || 0,
        splitCoInsurance: splitCoInsurance && dossier.coInsurers.length >= 2,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de l’émission.');
    }
  };

  const handleDownloadInvoiceDocx = async (invId: string) => {
    const inv = state.invoices.find((i) => i.id === invId);
    if (!inv) return;
    const dos = state.dossiers.find((d) => d.id === inv.dossierId);
    const blob = await generateInvoiceDocxBlob(inv, dos, state);
    triggerBlobDownload(blob, `${inv.invoiceNumber}_${inv.dossierCode}.docx`);
  };

  const filteredInvoices = useMemo(
    () =>
      state.invoices.filter((i) => officeFilter === 'all' || i.office === officeFilter),
    [state.invoices, officeFilter]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#02085A]">
            Atelier de Facturation Déterministe & Co-Assurance
          </h1>
          <p className="text-xs text-slate-500">
            Prochaine numérotation séquentielle : <strong className="font-mono">{nextNumber}</strong> · Verrou anti-double facturation & débours 0% TVA
          </p>
        </div>
      </div>

      {/* Atelier Préparation */}
      {dossier && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                1. Sélectionner le dossier à facturer
              </label>
              <select
                value={dossier.id}
                onChange={(e) => setSelectedDossierId(e.target.value)}
                className="w-full sm:w-auto flex-1 max-w-md rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#02085A]"
              >
                {visibleDossiers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.clientName}
                  </option>
                ))}
              </select>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {errorMsg}
              </div>
            )}

            {/* Diligences non facturées */}
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-[#02085A] mb-2">
                <span>Diligences non facturées ({unbilledTime.length})</span>
                <span className="font-mono">{formatHours(unbilledTime.reduce((s, t) => s + t.hours, 0))}</span>
              </div>
              {unbilledTime.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                  Aucune diligence en attente de facturation sur {dossier.code}.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {unbilledTime.map((t) => {
                    const checked = selectedTimeIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 text-xs cursor-pointer transition ${
                          checked ? 'border-[#02085A]/40 bg-blue-50/30' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedTimeIds((prev) =>
                                prev.includes(t.id)
                                  ? prev.filter((x) => x !== t.id)
                                  : [...prev, t.id]
                              )
                            }
                            className="mt-0.5"
                          />
                          <div>
                            <div className="font-semibold text-slate-800">
                              {TIME_CATEGORY_LABELS[t.category]} ({t.date})
                            </div>
                            <div className="text-slate-500">{t.description}</div>
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="font-semibold text-[#02085A]">
                            {formatEur(roundCents(t.hours * t.hourlyRateHT))}
                          </div>
                          <div className="text-[10px] text-slate-500">{formatHours(t.hours)}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Frais & Débours non facturés */}
            <div>
              <div className="text-xs font-semibold text-[#02085A] mb-2">
                Frais (TVA 20%) & Débours Exonérés (0% TVA) ({unbilledExpenses.length})
              </div>
              {unbilledExpenses.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                  Aucun frais ni débours à facturer sur ce dossier.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {unbilledExpenses.map((e) => {
                    const checked = selectedExpenseIds.includes(e.id);
                    return (
                      <label
                        key={e.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs cursor-pointer ${
                          checked ? 'border-[#02085A]/40 bg-blue-50/30' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedExpenseIds((prev) =>
                                prev.includes(e.id)
                                  ? prev.filter((x) => x !== e.id)
                                  : [...prev, e.id]
                              )
                            }
                          />
                          <div>
                            <div className="font-semibold text-slate-800">{e.label}</div>
                            <div className="text-slate-500">
                              {e.kind === 'debours_exonere_tva'
                                ? 'Débours (0% TVA — art. 267-II CGI)'
                                : 'Frais refacturable (TVA 20%)'}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-semibold text-[#02085A]">
                          {formatEur(e.amountHT)} HT
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Récapitulatif & Co-Assurance */}
          <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                2. Récapitulatif & Émission Officielle
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Objet de la note d’honoraires
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Provision déjà encaissée à déduire (€ TTC)
                </label>
                <input
                  type="number"
                  value={provision}
                  onChange={(e) => setProvision(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>

              {dossier.coInsurers.length >= 2 && (
                <div className="rounded-xl border border-[#B5945B]/50 bg-[#FDFBF7] p-3 text-xs space-y-2">
                  <label className="flex items-center justify-between font-semibold text-[#02085A] cursor-pointer">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-[#B5945B]" />
                      Ventilation Co-Assurance automatique
                    </span>
                    <input
                      type="checkbox"
                      checked={splitCoInsurance}
                      onChange={(e) => setSplitCoInsurance(e.target.checked)}
                    />
                  </label>
                  {splitCoInsurance && (
                    <div className="space-y-1 border-t border-[#B5945B]/20 pt-2">
                      {dossier.coInsurers.map((c) => (
                        <div key={c.id} className="flex justify-between text-slate-700">
                          <span>
                            {c.insurerName} ({c.percentage}%)
                          </span>
                          <span className="font-mono font-semibold">
                            {formatEur(roundCents((preview.netPayableTTC * c.percentage) / 100))}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl bg-[#F7F8FB] border border-slate-200 p-4 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Honoraires HT</span>
                  <span className="font-mono font-semibold">{formatEur(preview.honorairesHT)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Frais refacturables HT</span>
                  <span className="font-mono font-semibold">{formatEur(preview.fraisHT)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">TVA 20% (Honoraires + Frais)</span>
                  <span className="font-mono font-semibold">{formatEur(preview.vatAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Débours exonérés (0% TVA)</span>
                  <span className="font-mono font-semibold">{formatEur(preview.deboursNoVAT)}</span>
                </div>
                {preview.provisionDeducted > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Provision déduite</span>
                    <span className="font-mono">- {formatEur(preview.provisionDeducted)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-[#02085A]">
                  <span>Net à payer TTC</span>
                  <span className="font-mono">{formatEur(preview.netPayableTTC)}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleEmit}
              disabled={selectedTimeIds.length === 0 && selectedExpenseIds.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#02085A] py-3 text-xs font-semibold text-white hover:bg-[#015292] disabled:opacity-40 transition"
            >
              <ShieldCheck className="h-4 w-4 text-[#E5C98B]" />
              {splitCoInsurance && dossier.coInsurers.length >= 2
                ? `Émettre ${dossier.coInsurers.length} factures co-assurance`
                : `Émettre la note ${nextNumber}`}
            </button>
          </div>
        </div>
      )}

      {/* Registre des factures */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-[#02085A]" />
            <h2 className="font-serif text-lg font-bold text-[#02085A]">
              Registre des Notes d’Honoraires & Avoirs
            </h2>
          </div>
          <span className="text-xs text-slate-500">{filteredInvoices.length} pièces comptables</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">N° Facture</th>
                <th className="px-4 py-3">Dossier & Bureau</th>
                <th className="px-4 py-3">Destinataire</th>
                <th className="px-4 py-3 text-right">HT Taxable</th>
                <th className="px-4 py-3 text-right">Débours 0%</th>
                <th className="px-4 py-3 text-right">Net TTC</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-bold text-[#02085A] whitespace-nowrap">
                    {inv.invoiceNumber}
                    <div className="font-sans text-[10px] font-normal text-slate-500">
                      {inv.issueDate}
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openDossier(inv.dossierId)}
                      className="font-mono font-semibold text-[#015292] hover:underline"
                    >
                      {inv.dossierCode}
                    </button>
                    <div className="text-[11px] text-slate-500">
                      {OFFICE_SHORT_LABELS[inv.office]}
                    </div>
                  </td>
                  <td className="px-4 py-3 max-w-xs">
                    <div className="font-medium text-slate-900 truncate">{inv.recipientName}</div>
                    <div className="text-[11px] text-slate-500 truncate">{inv.subject}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatEur(inv.subtotalTaxableHT)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatEur(inv.deboursNoVAT)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-[#02085A] whitespace-nowrap">
                    {formatEur(inv.netPayableTTC)}
                    {inv.provisionDeducted > 0 && (
                      <div className="text-[10px] font-normal text-emerald-700">
                        Prov. -{formatEur(inv.provisionDeducted)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        inv.isCreditNote
                          ? 'bg-purple-100 text-purple-800'
                          : inv.status === 'payee'
                            ? 'bg-emerald-100 text-emerald-800'
                            : inv.status === 'en_retard'
                              ? 'bg-rose-100 text-rose-800'
                              : inv.status === 'annulee_par_avoir'
                                ? 'bg-slate-200 text-slate-600'
                                : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {inv.isCreditNote
                        ? 'Avoir'
                        : inv.status === 'payee'
                          ? 'Réglée'
                          : inv.status === 'en_retard'
                            ? 'En retard'
                            : inv.status === 'annulee_par_avoir'
                              ? 'Annulée'
                              : 'Émise'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                    <button
                      type="button"
                      onClick={() => handleDownloadInvoiceDocx(inv.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#02085A] hover:bg-slate-100"
                    >
                      <Download className="h-3 w-3" /> Word
                    </button>
                    {(inv.status === 'emise' || inv.status === 'en_retard') && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            markInvoicePaid(
                              inv.id,
                              new Date().toISOString().slice(0, 10),
                              'Virement SEPA'
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Encaisser
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCreditTargetId(inv.id);
                            setCreditReason('Rectification quote-part / remise');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <FileWarning className="h-3 w-3" /> Avoir
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Avoir */}
      {creditTargetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-xl">
            <h3 className="font-serif text-lg font-bold text-[#02085A]">Émettre un Avoir</h3>
            <input
              type="text"
              value={creditReason}
              onChange={(e) => setCreditReason(e.target.value)}
              placeholder="Motif de l’avoir..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreditTargetId(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  emitCreditNote(
                    creditTargetId,
                    creditReason || 'Annulation rectificative',
                    new Date().toISOString().slice(0, 10)
                  );
                  setCreditTargetId(null);
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Confirmer l’Avoir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
