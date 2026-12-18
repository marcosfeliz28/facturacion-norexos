import { money } from "@fitstore/shared";

type Session = {
  id: string;
  label: string;
  sharedTerminal?: {
    withSessionIds: string[];
    group: string;
    declaredCard: string;
  } | null;
};

export type TerminalOptions = { enabled: boolean; sessions: Session[] };

export const discrepancyMessage =
  "Los totales del voucher no coinciden. Revisa las declaraciones del grupo con gerencia.";

export function SharedTerminalNotice({
  detail,
}: {
  detail?: {
    withLabels: string[];
    pending: boolean;
    discrepancy: boolean;
    included: boolean;
  };
}) {
  if (!detail) return null;
  return (
    <div style={{ overflowWrap: "anywhere" }}>
      <strong>
        Terminal compartido con la caja de {detail.withLabels.join(", ")}
      </strong>
      <div>
        {detail.pending
          ? "Diferencia pendiente hasta el último cierre del grupo."
          : detail.included
            ? "Tarjeta incluida en el grupo. La diferencia se indica en la última caja."
            : "Diferencia de tarjeta de todo el grupo."}
      </div>
      {detail.discrepancy && <strong role="alert">{discrepancyMessage}</strong>}
    </div>
  );
}

// Un grupo iniciado por otra caja ya tiene integrantes fijos. El servidor
// vuelve a validar los identificadores bajo el bloqueo de la sucursal.
export function terminalGroup(
  current: string,
  options: TerminalOptions | undefined,
  selection: string[],
) {
  const others = options?.enabled
    ? options.sessions.filter((s) => s.id !== current)
    : [];
  const pending = others.find((s) =>
    s.sharedTerminal?.withSessionIds.includes(current),
  );
  const ids = pending?.sharedTerminal
    ? [
        pending.id,
        ...pending.sharedTerminal.withSessionIds.filter((id) => id !== current),
      ]
    : selection;
  const reserved = new Set(
    others.flatMap((s) => s.sharedTerminal?.withSessionIds ?? []),
  );
  const choices = others.filter((s) =>
    pending ? ids.includes(s.id) : !s.sharedTerminal && !reserved.has(s.id),
  );
  return {
    ids,
    choices,
    locked: !!pending,
    stale: ids.some((id) => !choices.some((s) => s.id === id)),
  };
}

export function SharedTerminalFields({
  group,
  declared,
  onSelect,
}: {
  group: ReturnType<typeof terminalGroup>;
  declared: string;
  onSelect: (ids: string[]) => void;
}) {
  const { ids, choices, locked, stale } = group;
  if (stale)
    return (
      <p role="alert">
        Las cajas disponibles cambiaron. Vuelve a abrir el cierre para revisar
        el grupo.
      </p>
    );
  if (!choices.length) return null;
  const selected = choices.filter((s) => ids.includes(s.id));
  const discrepancy =
    declared.trim() !== "" &&
    selected.some(
      (s) =>
        s.sharedTerminal &&
        money(s.sharedTerminal.declaredCard) !== money(declared),
    );
  return (
    <div
      role="group"
      aria-label="Terminal compartido"
      className="field full"
      style={{ overflowWrap: "anywhere" }}
    >
      <strong>Terminal compartido</strong>
      <small>
        {locked
          ? "Otra caja ya inició este grupo. Confirma el lote y declara el total completo del voucher."
          : "Marca solo las otras cajas que usaron este lote. Cada caja debe declarar el total completo del mismo voucher."}
      </small>
      {choices.map(({ id, label }) => (
        <label key={id} className="field checkbox-field">
          <input
            type="checkbox"
            disabled={locked}
            checked={ids.includes(id)}
            onChange={(event) =>
              onSelect(
                event.target.checked
                  ? [...ids, id]
                  : ids.filter((value) => value !== id),
              )
            }
          />
          <span>{label}</span>
        </label>
      ))}
      {!!selected.length && (
        <p className="close-reminder" role="status">
          Terminal compartido con la caja de{" "}
          {selected.map((s) => s.label).join(", ")}. La última caja mostrará la
          diferencia de todo el grupo.
        </p>
      )}
      {discrepancy && (
        <p className="close-pending-warning" role="alert">
          {discrepancyMessage} Puedes continuar con el cierre.
        </p>
      )}
    </div>
  );
}
