import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@fitstore/ui";
import { api } from "./api";
import { QueryState } from "./helpers";
import { ProofThumb } from "./Tienda";

/** Todas las fotos conservadas de transferencias corregidas (D3), por página o
 * por número de factura: la bitácora de arriba solo trae las últimas 300 entradas. */
export function KeptProofs({ english: en }: { english: boolean }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["audit", "kept-proofs", search, page],
    queryFn: () =>
      api<{ hasMore: boolean; rows: { id: string; createdAt: string; number: string }[] }>(
        `/audit-log/proofs?search=${encodeURIComponent(search)}&page=${page}`,
      ),
  });
  return (
    <section aria-labelledby="kept-proofs-title">
      <div className="panel-heading">
        <h2 id="kept-proofs-title">{en ? "Kept proofs" : "Comprobantes conservados"}</h2>
        <label className="field">
          <span>{en ? "Search by invoice number" : "Buscar por número de factura"}</span>
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      <QueryState english={en} query={list}>
        {list.data?.rows.length ? (
          <div className="table-wrap" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>{en ? "CORRECTED" : "CORREGIDA"}</th>
                  <th>{en ? "INVOICE" : "FACTURA"}</th>
                  <th>{en ? "PHOTO" : "FOTO"}</th>
                </tr>
              </thead>
              <tbody>
                {list.data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {new Date(row.createdAt).toLocaleString("es-DO", {
                        timeZone: "America/Santo_Domingo",
                      })}
                    </td>
                    <td>{row.number}</td>
                    <td>
                      <ProofThumb paymentId={row.id} hasProof path={"/audit-log/proofs/" + row.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            {search
              ? en ? "No kept proofs for that invoice." : "Esa factura no tiene comprobantes conservados."
              : en ? "No kept proofs yet." : "Todavía no hay comprobantes conservados."}
          </p>
        )}
      </QueryState>
      {(page > 1 || list.data?.hasMore) && (
        <div className="pagination">
          <span>{en ? `Page ${page}` : `Página ${page}`}</span>
          <Button variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>
            {en ? "Previous" : "Anterior"}
          </Button>
          <Button variant="ghost" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>
            {en ? "Next" : "Siguiente"}
          </Button>
        </div>
      )}
    </section>
  );
}
