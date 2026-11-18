'use client';

import { useRef, useState } from 'react';

/**
 * Lista de ingresos como tabla compacta, igual que ExpenseTable: una línea por ingreso y un único
 * panel de edición debajo (no un formulario por fila). Borrar pide confirmación en la propia fila,
 * sin window.confirm (que en algunos navegadores no responde y cancelaba el envío).
 */
type Row = {
  id: string; dateLabel: string; expectedOn: string; name: string; amountLabel: string; amountCents: number;
  scope: 'shared' | 'personal'; frequency: string; status: 'previsto' | 'recibido' | 'cancelado';
  statusLabel: string; frequencyLabel: string; ownerLabel: string | null; canEdit: boolean;
};
type Option = { value: string; label: string };
type Labels = {
  colDate: string; colName: string; colAmount: string; colStatus: string; shared: string;
  fName: string; fAmount: string; fScope: string; fFreq: string; fDate: string;
  markReceived: string; save: string; cancel: string; edit: string; editTitle: string; del: string;
  confirmSure: string; confirmYes: string;
};
type Action = (formData: FormData) => void;

export default function IncomeTable({
  rows, scopes, frequencies, labels, householdId, updateAction, deleteAction, statusAction,
}: {
  rows: Row[]; scopes: Option[]; frequencies: Option[]; labels: Labels; householdId: string;
  updateAction: Action; deleteAction: Action; statusAction: Action;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const hidden = (id?: string) => (
    <>
      <input type="hidden" name="household" value={householdId} />
      <input type="hidden" name="section" value="gastos" />
      {id && <input type="hidden" name="id" value={id} />}
    </>
  );

  return (
    <>
      <div className="eco-table-wrap">
        <table className="eco-table">
          <thead>
            <tr><th>{labels.colDate}</th><th>{labels.colName}</th><th>{labels.colAmount}</th><th>{labels.colStatus}</th><th aria-hidden="true" /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={selectedId === r.id ? 'eco-row-selected' : undefined}>
                <td data-label={labels.colDate}>{r.dateLabel}</td>
                <td data-label={labels.colName}>
                  {r.name} <span className="badge">{r.frequencyLabel}</span>
                  {r.scope === 'shared' && <span className="badge">{labels.shared}</span>}
                  {r.ownerLabel && <small className="eco-sub">{r.ownerLabel}</small>}
                </td>
                <td data-label={labels.colAmount}><span className="money-in">{r.amountLabel}</span></td>
                <td data-label={labels.colStatus}>
                  {r.status === 'recibido' || !r.canEdit ? <span className="badge">{r.statusLabel}</span> : (
                    <form action={statusAction}>
                      {hidden(r.id)}<input type="hidden" name="status" value="recibido" />
                      <button className="button small ghost" type="submit" aria-label={`${labels.markReceived}: ${r.name}`}>{labels.markReceived}</button>
                    </form>
                  )}
                </td>
                <td className="eco-table-actions">
                  {r.canEdit && (confirmId === r.id ? (
                    <span className="eco-confirm-delete">
                      <small>{labels.confirmSure}</small>
                      <form action={deleteAction}>{hidden(r.id)}
                        <button className="link eco-delete-yes" type="submit" aria-label={`${labels.del}: ${r.name}`}>{labels.confirmYes}</button>
                      </form>
                      <button type="button" className="link" onClick={() => setConfirmId(null)}>{labels.cancel}</button>
                    </span>
                  ) : (
                    <>
                      <button type="button" className="link" aria-label={`${labels.edit}: ${r.name}`}
                        onClick={() => { setSelectedId(r.id); requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })); }}>
                        {labels.edit}
                      </button>
                      <button type="button" className="link" aria-label={`${labels.del}: ${r.name}`} onClick={() => setConfirmId(r.id)}>×</button>
                    </>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div ref={panelRef}>
        {selected && (
          <details className="section eco-edit-panel" open>
            <summary>{labels.editTitle}: {selected.name}</summary>
            <form action={updateAction} key={selected.id}>
              {hidden(selected.id)}
              <label>{labels.fName}<input name="name" defaultValue={selected.name} required maxLength={120} /></label>
              <label>{labels.fAmount}<input name="amount" inputMode="decimal" defaultValue={(selected.amountCents / 100).toFixed(2).replace('.', ',')} required maxLength={20} /></label>
              <label>{labels.fScope}
                <select name="scope" defaultValue={selected.scope}>{scopes.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
              </label>
              <label>{labels.fFreq}
                <select name="frequency" defaultValue={selected.frequency}>{frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
              </label>
              <label>{labels.fDate}<input type="date" name="date" defaultValue={selected.expectedOn} required /></label>
              <div className="eco-edit-actions">
                <button className="button small" type="submit">{labels.save}</button>
                <button className="button small secondary" type="button" onClick={() => setSelectedId(null)}>{labels.cancel}</button>
              </div>
            </form>
          </details>
        )}
      </div>
    </>
  );
}
