// Licencias del instalado en el panel de la operadora (/plataforma), paso 4 de
// DISENO_SERVIDOR_LICENCIAS.md: clientes, emitir, mejorar de plan, renovar soporte,
// revocar y ver cuáles vencen. El texto de la licencia y el token de renovación se
// muestran UNA vez: el servidor no los guarda.
import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@fitstore/ui";

type Limits = { branches: number; boxes: number; users: number };
export const LICENSE_PLAN_OPTIONS: { key: string; label: string; limits: Limits }[] = [
  { key: "autoservicio", label: "Autoservicio", limits: { branches: 1, boxes: 1, users: 2 } },
  { key: "basico", label: "Básico", limits: { branches: 1, boxes: 2, users: 3 } },
  { key: "pro", label: "Pro", limits: { branches: 2, boxes: 6, users: 10 } },
  { key: "premium", label: "Premium", limits: { branches: 5, boxes: 20, users: 30 } },
];
/** Nombre del plan cuyos límites coinciden; si no, «A medida». */
export const planNameOf = (limits: Limits) =>
  LICENSE_PLAN_OPTIONS.find(
    (p) => p.limits.branches === limits.branches && p.limits.boxes === limits.boxes && p.limits.users === limits.users,
  )?.label ?? "A medida";

type Customer = { id: string; customerTenantId: string; name: string; contact: string | null };
type Row = {
  customerId: string;
  customerName: string;
  customerTenantId: string;
  installationId: string;
  lastSeenAt: string | null;
  license: {
    issuedAt: string;
    supportUntil: string;
    status: "active" | "revoked";
    operation: string;
    limits: Limits;
    supportDaysLeft: number;
  } | null;
};
type Issued = { installationId: string; operation: string; licenseText?: string; renewToken?: string; replayed: boolean };
export type PlatformCall = <T>(path: string, body?: object) => Promise<T>;

const dateText = (value: string) =>
  new Date(value).toLocaleDateString("es-DO", { day: "2-digit", month: "short", year: "numeric" });

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-lg">{title}</h2>
      {children}
    </section>
  );
}
function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-base">
      <span className="font-semibold text-slate-800">{text}</span>
      {children}
    </label>
  );
}

/** Se muestra una sola vez, justo después de emitir. */
function Delivery({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const [copied, setCopied] = useState("");
  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied("");
    }
  };
  if (issued.replayed || !issued.licenseText)
    return (
      <Box title="Operación ya registrada">
        <p>
          Esa operación ya se había hecho; el texto de la licencia no se guarda. Si lo perdió, use «Reemitir».
        </p>
        <Button variant="secondary" onClick={onClose}>Cerrar</Button>
      </Box>
    );
  return (
    <Box title="Entregue esto al cliente (solo se muestra ahora)">
      <Label text="Texto de la licencia (pegar en Ajustes → Licencia)">
        <textarea readOnly rows={5} value={issued.licenseText} className="break-all text-sm" />
      </Label>
      <Button variant="secondary" onClick={() => copy("licencia", issued.licenseText!)}>
        {copied === "licencia" ? "Copiado" : "Copiar licencia"}
      </Button>
      {issued.renewToken && (
        <>
          <Label text="Credencial de renovación de este equipo (PRODUCT_LOCAL_LICENSE_RENEW_TOKEN)">
            <input readOnly value={issued.renewToken} className="break-all text-sm" />
          </Label>
          <Button variant="secondary" onClick={() => copy("token", issued.renewToken!)}>
            {copied === "token" ? "Copiado" : "Copiar credencial"}
          </Button>
        </>
      )}
      <Button onClick={onClose}>Ya lo entregué</Button>
    </Box>
  );
}

type Action = "mejorar" | "renovar" | "revocar";
function RowActions({
  row,
  call,
  operadora,
  onDone,
  onError,
}: {
  row: Row;
  call: PlatformCall;
  operadora: string;
  onDone: (issued: Issued) => void;
  onError: (message: string) => void;
}) {
  const [action, setAction] = useState<Action | "">("");
  const [plan, setPlan] = useState("pro");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  // La misma operación se reintenta con el mismo id: una respuesta perdida no duplica nada.
  const [operationId, setOperationId] = useState(() => crypto.randomUUID());
  const id = encodeURIComponent(row.installationId);
  const revoked = row.license?.status === "revoked";
  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!action) return;
    setBusy(true);
    try {
      const base = { operationId, operadora };
      const issued =
        action === "mejorar"
          ? await call<Issued>(`/licenses/${id}/upgrade`, { ...base, plan, pagoConfirmado: true, referencia: reference })
          : action === "renovar"
            ? await call<Issued>(`/licenses/${id}/renew`, { ...base, pagoConfirmado: true, referencia: reference })
            : await call<Issued>(`/licenses/${id}/revoke`, { ...base, motivo: reason, confirmar: true });
      setAction("");
      setOperationId(crypto.randomUUID());
      setConfirmed(false);
      onDone(issued);
    } catch (cause) {
      onError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const reissue = async () => {
    setBusy(true);
    try {
      onDone(await call<Issued>(`/licenses/${id}/reissue`, { operationId: crypto.randomUUID(), operadora }));
    } catch (cause) {
      onError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!row.license) return null;
  return (
    <div className="flex flex-col gap-2">
      {!revoked && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => setAction("mejorar")}>Mejorar plan</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setAction("renovar")}>Renovar soporte</Button>
          <Button variant="secondary" disabled={busy} onClick={reissue}>Reemitir</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setAction("revocar")}>Revocar</Button>
        </div>
      )}
      {action && (
        <form onSubmit={run} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3">
          {action === "mejorar" && (
            <Label text="Plan nuevo (se cobra la diferencia entre planes; solo sube)">
              <select value={plan} onChange={(e) => setPlan(e.target.value)}>
                {LICENSE_PLAN_OPTIONS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label} · {p.limits.branches} suc. · {p.limits.boxes} cajas · {p.limits.users} usuarios
                  </option>
                ))}
              </select>
            </Label>
          )}
          {action !== "revocar" ? (
            <>
              <Label text="Referencia del pago confirmado (transferencia o recibo)">
                <input value={reference} onChange={(e) => setReference(e.target.value)} minLength={3} maxLength={120} required />
              </Label>
              <label className="flex items-center gap-2 text-base">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} required />
                Ya confirmé el pago en el banco
              </label>
            </>
          ) : (
            <>
              <div className="text-base font-semibold text-red-900">
                La revocación bloquea el equipo por completo, ventas incluidas. Solo debe hacerse a propósito.
              </div>
              <Label text="Motivo (queda en la bitácora)">
                <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required />
              </Label>
              <label className="flex items-center gap-2 text-base">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} required />
                Entiendo que este equipo quedará bloqueado
              </label>
            </>
          )}
          <div className="flex gap-2">
            <Button disabled={busy || !confirmed}>{busy ? "Procesando…" : "Confirmar"}</Button>
            <Button type="button" variant="secondary" onClick={() => setAction("")}>Cancelar</Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function PlatformLicenses({ call }: { call: PlatformCall }) {
  const client = useQueryClient();
  const [operadora, setOperadora] = useState("");
  const [onlyExpiring, setOnlyExpiring] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState("");
  const rows = useQuery({
    queryKey: ["platform", "licenses", onlyExpiring],
    queryFn: () => call<Row[]>(onlyExpiring ? "/licenses?porVencer=1" : "/licenses"),
  });
  const customers = useQuery({ queryKey: ["platform", "license-customers"], queryFn: () => call<Customer[]>("/licenses/customers") });
  const refresh = () => client.invalidateQueries({ queryKey: ["platform"] });
  const done = (result: Issued) => {
    setError("");
    setIssued(result);
    void refresh();
  };
  const operatorOk = operadora.trim().length >= 2;

  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const addCustomer = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await call("/licenses/customers", { name, ...(contact.trim() ? { contact } : {}) });
      setName("");
      setContact("");
      setError("");
      void refresh();
    } catch (cause) {
      setError((cause as Error).message);
    }
  };

  const [emit, setEmit] = useState({ customerId: "", installationId: "", deviceHash: "", plan: "basico", supportUntil: "" });
  const [emitOp, setEmitOp] = useState(() => crypto.randomUUID());
  const [emitBusy, setEmitBusy] = useState(false);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    setEmitBusy(true);
    try {
      const result = await call<Issued>("/licenses", {
        operationId: emitOp,
        operadora,
        customerId: emit.customerId,
        installationId: emit.installationId.trim(),
        deviceHash: emit.deviceHash.trim().toLowerCase(),
        plan: emit.plan,
        ...(emit.supportUntil ? { supportUntil: emit.supportUntil } : {}),
      });
      setEmitOp(crypto.randomUUID());
      setEmit({ ...emit, installationId: "", deviceHash: "" });
      done(result);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setEmitBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl">Licencias del instalado</h2>
      <Label text="Su nombre (queda en la bitácora de cada operación)">
        <input value={operadora} onChange={(e) => setOperadora(e.target.value)} minLength={2} maxLength={80} />
      </Label>
      {error && <div role="alert" className="rounded-lg bg-red-100 p-3 text-base text-red-900">{error}</div>}
      {issued && <Delivery issued={issued} onClose={() => setIssued(null)} />}

      <Box title="Licencias emitidas">
        <label className="flex items-center gap-2 text-base">
          <input type="checkbox" checked={onlyExpiring} onChange={(e) => setOnlyExpiring(e.target.checked)} />
          Solo las que vencen en 30 días
        </label>
        {rows.isLoading && <div>Cargando…</div>}
        {rows.error && <div role="alert">{(rows.error as Error).message}</div>}
        {rows.data?.length === 0 && <div>Aún no hay licencias.</div>}
        <ul className="flex flex-col gap-3">
          {rows.data?.map((row) => (
            <li key={row.installationId} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
              <div className="break-words text-base font-bold">{row.customerName}</div>
              <div className="break-all text-sm text-slate-700">Instalación: {row.installationId}</div>
              {row.license ? (
                <div className="text-base">
                  {row.license.status === "revoked" ? (
                    <strong className="text-red-900">REVOCADA</strong>
                  ) : (
                    <>
                      {planNameOf(row.license.limits)} · {row.license.limits.branches} suc. · {row.license.limits.boxes} cajas ·{" "}
                      {row.license.limits.users} usuarios
                    </>
                  )}
                  <br />
                  Soporte hasta {dateText(row.license.supportUntil)} (
                  {row.license.supportDaysLeft >= 0 ? `${row.license.supportDaysLeft} días` : "vencido"})
                </div>
              ) : (
                <div>Sin licencia emitida.</div>
              )}
              <RowActions row={row} call={call} operadora={operadora.trim()} onDone={done} onError={setError} />
            </li>
          ))}
        </ul>
      </Box>

      <Box title="Nuevo cliente">
        <form onSubmit={addCustomer} className="flex flex-col gap-2">
          <Label text="Nombre del negocio">
            <input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} required />
          </Label>
          <Label text="Contacto (opcional)">
            <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200} />
          </Label>
          <Button disabled={!name.trim()}>Crear cliente</Button>
        </form>
      </Box>

      <Box title="Emitir licencia nueva">
        <form onSubmit={send} className="flex flex-col gap-2">
          <Label text="Cliente">
            <select value={emit.customerId} onChange={(e) => setEmit({ ...emit, customerId: e.target.value })} required>
              <option value="">Elija un cliente</option>
              {customers.data?.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Label>
          <Label text="Código de instalación (lo copia el cliente de Ajustes → Licencia)">
            <input value={emit.installationId} onChange={(e) => setEmit({ ...emit, installationId: e.target.value })} maxLength={200} required />
          </Label>
          <Label text="Huella del equipo (64 caracteres, de la misma pantalla)">
            <input
              value={emit.deviceHash}
              onChange={(e) => setEmit({ ...emit, deviceHash: e.target.value })}
              pattern="[0-9a-fA-F]{64}"
              title="64 caracteres, solo 0-9 y a-f"
              required
            />
          </Label>
          <Label text="Plan">
            <select value={emit.plan} onChange={(e) => setEmit({ ...emit, plan: e.target.value })}>
              {LICENSE_PLAN_OPTIONS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label} · {p.limits.branches} suc. · {p.limits.boxes} cajas · {p.limits.users} usuarios
                </option>
              ))}
            </select>
          </Label>
          <Label text="Soporte hasta (vacío = un año)">
            <input type="date" value={emit.supportUntil} onChange={(e) => setEmit({ ...emit, supportUntil: e.target.value })} />
          </Label>
          <div className="text-sm text-slate-700">
            El cliente debe tener configurado el código de empresa que se le asignó ({customers.data?.find((c) => c.id === emit.customerId)?.customerTenantId ?? "elija un cliente"}).
          </div>
          <Button disabled={emitBusy || !operatorOk}>{emitBusy ? "Firmando…" : "Emitir licencia"}</Button>
          {!operatorOk && <div className="text-sm">Escriba su nombre arriba para poder emitir.</div>}
        </form>
      </Box>
    </div>
  );
}
