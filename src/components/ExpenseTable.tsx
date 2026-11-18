'use client';

import { useRef, useState } from 'react';

type Row = {
  id: string;
  dateLabel: string;
  spentOn: string;
  icon: string;
  description: string;
  categoryLabel: string;
  amountLabel: string;
  amountCents: number;
  category: string;
  scope: 'shared' | 'personal';
  kind: 'one_off' | 'fixed';
  paidBy: string;
  paidByLabel: string;
  splitLabel: string | null;
  participantIds: string[];
  shareCents: Record<string, number>;
  canEdit: boolean;
  deleteLabel: string;
  personalBadge: boolean;
  fixedBadge: boolean;
};

type ListItem = { kind: 'header'; key: string; label: string } | { kind: 'row'; row: Row };

type Option = { value: string; label: string };
type Adult = { id: string; name: string };

type Labels = {
  colDate: string; colDesc: string; colAmount: string; colPaidBy: string;
  fDesc: string; fAmount: string; fCategory: string; fScope: string; fKind: string; fDate: string; fPaidBy: string;
  fSplit: string; fSplitHint: string; fSplitMode: string; splitEqual: string; splitCustom: string;
  splitCustomDetails: string; splitCustomHint: string;
  save: string; cancel: string; edit: string; editTitle: string; confirmSure: string; confirmYes: string;
  personalLabel: string; fixedLabel: string; potLabel: string;
};

export default function ExpenseTable({
  items, adults, categories, scopes, kinds, labels, today, householdId,
  updateAction, deleteAction,
}: {
  items: ListItem[]; adults: Adult[]; categories: Option[]; scopes: Option[]; kinds: Option[]; labels: Labels;
  today: string; householdId: string;
  updateAction: (formData: FormData) => void; deleteAction: (formData: FormData) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const rows = items.filter((i): i is { kind: 'row'; row: Row } => i.kind === 'row').map((i) => i.row);
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  const select = (id: string) => {
    setSelectedId(id);
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  return (
    <>
      <div className="eco-table-wrap">
        <table className="eco-table">
          <thead>
            <tr>
              <th>{labels.colDate}</th><th>{labels.colDesc}</th><th>{labels.colAmount}</th><th>{labels.colPaidBy}</th><th aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              if (item.kind === 'header') {
                return <tr key={item.key}><td className="eco-group-header" colSpan={5}>{item.label}</td></tr>;
              }
              const r = item.row;
              return (
                <tr key={r.id} className={selectedId === r.id ? 'eco-row-selected' : undefined}>
                  <td data-label={labels.colDate}>{r.dateLabel}</td>
                  <td data-label={labels.colDesc}>
                    <span aria-hidden="true">{r.icon}</span> {r.description}{' '}
                    <span className="badge">{r.categoryLabel}</span>
                    {r.personalBadge && <span className="badge">{labels.personalLabel}</span>}
                    {r.fixedBadge && <span className="badge">{labels.fixedLabel}</span>}
                  </td>
                  <td data-label={labels.colAmount}>{r.amountLabel}</td>
                  <td data-label={labels.colPaidBy}>{r.paidByLabel}{r.splitLabel ? ` · ${r.splitLabel}` : ''}</td>
                  <td className="eco-table-actions">
                    {r.canEdit && (
                      confirmDeleteId === r.id ? (
                        <span className="eco-confirm-delete">
                          <small>{labels.confirmSure}</small>
                          <form action={deleteAction} className="inline">
                            <input type="hidden" name="household" value={householdId} />
                            <input type="hidden" name="section" value="gastos" />
                            <input type="hidden" name="id" value={r.id} />
                            <button className="link eco-delete-yes" type="submit" aria-label={r.deleteLabel}>{labels.confirmYes}</button>
                          </form>
                          <button type="button" className="link" onClick={() => setConfirmDeleteId(null)}>{labels.cancel}</button>
                        </span>
                      ) : (
                        <>
                          <button type="button" className="link" onClick={() => select(r.id)} aria-label={`${labels.edit}: ${r.description}`}>{labels.edit}</button>
                          <button type="button" className="link" onClick={() => setConfirmDeleteId(r.id)} aria-label={r.deleteLabel}>×</button>
                        </>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div ref={panelRef}>
        {selected && (
          <details className="section eco-edit-panel" open>
            <summary>{labels.editTitle}: {selected.description}</summary>
            <form action={updateAction} key={selected.id}>
              <input type="hidden" name="household" value={householdId} />
              <input type="hidden" name="section" value="gastos" />
              <input type="hidden" name="id" value={selected.id} />
              <label>{labels.fDesc}<input name="description" defaultValue={selected.description} required maxLength={120} /></label>
              <label>{labels.fAmount}<input name="amount" inputMode="decimal" defaultValue={(selected.amountCents / 100).toFixed(2).replace('.', ',')} required maxLength={20} /></label>
              <label>{labels.fCategory}
                <select name="category" defaultValue={selected.category}>{categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
              </label>
              <label>{labels.fScope}
                <select name="scope" defaultValue={selected.scope}>{scopes.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
              </label>
              <label>{labels.fKind}
                <select name="kind" defaultValue={selected.kind}>{kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
              </label>
              <label>{labels.fDate}<input type="date" name="date" defaultValue={selected.spentOn} max={today} required /></label>
              <label>{labels.fPaidBy}
                <select name="paidBy" defaultValue={selected.paidBy}>
                  {(labels.potLabel || selected.paidBy === 'pot') && <option value="pot">{labels.potLabel || '🏦'}</option>}
                  {adults.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <fieldset><legend>{labels.fSplit}</legend>
                <p><small>{labels.fSplitHint}</small></p>
                {adults.map((m) => (
                  <label key={m.id} className="check">
                    <input type="checkbox" name="participants" value={m.id} defaultChecked={selected.participantIds.includes(m.id)} />{m.name}
                  </label>
                ))}
              </fieldset>
              <label>{labels.fSplitMode}
                <select name="splitMode" defaultValue="equal">
                  <option value="equal">{labels.splitEqual}</option>
                  <option value="custom">{labels.splitCustom}</option>
                </select>
              </label>
              <details className="section"><summary>{labels.splitCustomDetails}</summary>
                <p><small>{labels.splitCustomHint}</small></p>
                {adults.map((m) => (
                  <label key={m.id}>{m.name}
                    <input name={`share_${m.id}`} inputMode="decimal" maxLength={20}
                      defaultValue={selected.shareCents[m.id] ? (selected.shareCents[m.id] / 100).toFixed(2).replace('.', ',') : ''} />
                  </label>
                ))}
              </details>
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
