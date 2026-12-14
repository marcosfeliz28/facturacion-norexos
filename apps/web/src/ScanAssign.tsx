// «Asignar códigos con pistola»: la pistola USB escribe el código y pulsa Enter.
// Se recorre cada variante sin código propio (código = SKU o vacío), se escanea
// y se guarda con el mismo PATCH /variants/:id de «Editar variante». No toca
// precios, costos ni existencias; el servidor rechaza códigos repetidos.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ScanBarcode } from "lucide-react";
import { Button, Modal } from "@fitstore/ui";
import { loadCatalog } from "./api";
import { mutate, toast } from "./helpers";
import { useLanguage } from "./inicioLanguage";

export const needsOwnCode = (v: { sku: string; barcode?: string | null }) =>
  !v.barcode || v.barcode.trim().toLowerCase() === v.sku.trim().toLowerCase();

export function ScanAssignButton() {
  const en = useLanguage() === "en";
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <ScanBarcode size={16} />
        {en ? "Assign codes (scanner)" : "Asignar códigos (pistola)"}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={en ? "Assign barcodes with a scanner" : "Asignar códigos con pistola"}
        closeLabel={en ? "Close" : "Cerrar"}
      >
        {open && <ScanAssign en={en} />}
      </Modal>
    </>
  );
}

function ScanAssign({ en }: { en: boolean }) {
  const client = useQueryClient();
  const catalog = useQuery({ queryKey: ["catalog"], queryFn: loadCatalog });
  const field = useRef<HTMLInputElement>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useMemo(
    () =>
      (catalog.data || []).flatMap((p) =>
        p.variants
          .filter((v) => needsOwnCode(v) && !skipped.includes(v.id))
          .map((v) => ({ v, name: p.name })),
      ),
    [catalog.data, skipped],
  );
  const current = pending[0];
  useEffect(() => field.current?.focus(), [current?.v.id, error]);
  async function save() {
    const value = code.trim();
    if (!current || !value || busy) return;
    if (value.toLowerCase() === current.v.sku.toLowerCase()) {
      setError(en ? "That is the SKU, not a new code. Scan the product's barcode." : "Ese es el SKU, no un código nuevo. Escanea el código de barras del producto.");
      setCode("");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await mutate("/variants/" + current.v.id, { barcode: value }, "PATCH");
      setDone((n) => n + 1);
      setCode("");
      await client.invalidateQueries({ queryKey: ["catalog"] });
    } catch (e) {
      setError(
        (e instanceof Error && e.message) ||
          (en ? "Could not save. That code may already belong to another product." : "No se pudo guardar. Puede que ese código ya sea de otro producto."),
      );
      setCode("");
    } finally {
      setBusy(false);
    }
  }
  if (catalog.isPending) return <p>{en ? "Loading…" : "Cargando…"}</p>;
  if (!current)
    return (
      <p role="status">
        {en ? `Done: ${done} codes assigned.` : `Listo: ${done} códigos asignados.`}
      </p>
    );
  const attrs = Object.values(current.v.attributes || {}).join(" · ");
  return (
    <div>
      <p>
        {en ? "Scan the product's barcode. It saves on Enter." : "Escanea el código de barras del producto. Se guarda con Enter."}
      </p>
      <p>
        <strong>{current.name}</strong>
        {attrs && ` · ${attrs}`}
        <br />
        <small>
          SKU {current.v.sku} · {en ? "left" : "faltan"} {pending.length} · {en ? "assigned" : "asignados"} {done}
        </small>
      </p>
      <input
        ref={field}
        value={code}
        disabled={busy}
        autoComplete="off"
        inputMode="none"
        aria-label={en ? "Scanned barcode" : "Código escaneado"}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          }
        }}
      />
      {error && (
        <p role="alert" style={{ color: "var(--danger, #b42318)" }}>
          {error}
        </p>
      )}
      <p>
        <Button variant="secondary" onClick={() => { setSkipped((s) => [...s, current.v.id]); setCode(""); setError(""); }}>
          {en ? "Skip this one" : "Saltar este"}
        </Button>
      </p>
    </div>
  );
}
