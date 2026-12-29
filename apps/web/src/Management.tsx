import { CatalogPresentation } from "./CatalogPresentation";
import { ReportEmblem } from "./ReportVisuals";
import { reportLabel } from "./reportPresentationCopy";
import { PremiumWorkspace } from "./PremiumWorkspace";
import { customerAnonymizationText, operacionesText } from "./operacionesLanguage";
import { OperationsPresentation } from "./OperationsPresentation";
import { useOperationsText } from "./operationsLanguage";
import "./premiumOperations.css";
import { catalogText } from "./catalogLanguage";
import { handleCatalogImageError } from "./catalogImage";
import { SalesFusionStats, SalesFusionPreview } from "./SalesFusion";
import { useLanguage } from "./inicioLanguage";
import { inventoryText } from "./inventoryLanguage";
import { useInventoryAppearance } from "./inventoryAppearance";
import { InventoryProduct } from "./InventoryProduct";
import { InventoryAlerts } from "./InventoryAlerts";
import { InventoryMovements } from "./InventoryMovements";
import { InventorySummary } from "./InventorySummary";
import "./fusion-inventory.css";
import {
  CashElsewhere,
  Equipment,
  cashOnOtherDevice,
  registerTerminal,
  terminalIdentity,
} from "./realtime";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Download,
  Upload,
  Eye,
  Pencil,
  Printer,
  Sparkles,
  ArrowRight,
  Wallet,
  RefreshCw,
  FileText,
  ChevronRight,
  AlertTriangle,
  Boxes,
  ArrowDownToLine,
} from "lucide-react";
import { Button, Badge, Modal, Empty } from "@fitstore/ui";
import { formatMoney, can, DEFAULT_SETTINGS } from "@fitstore/shared";
import { marginHint } from "./productMargin";
import {
  api,
  post,
  loadCatalog,
  useStore,
  download,
  printPdf,
  DOWNLOAD_FAILED,
  localDB,
  syncSales,
  type Product,
} from "./api";
import {
  QueryState as BaseQueryState,
  CustomerPrivacyNotice,
  FormModal,
  ConfirmModal,
  type Field,
  attrLabel,
  dateLabel,
  today,
  toast,
  mutate,
  matchesWords,
  searchWords,
} from "./helpers";
import { confirmMargin, productSearchText } from "./catalogChecks";
import { PurchaseEditor, ReceiptEditor, ReceiptHistory } from "./Purchases";
import { WarehousesPanel } from "./WarehousesPanel";
import { CourierFeeEditor } from "./CourierFeeEditor";
import { SaleEditPanel, editableNow } from "./SaleEditPanel";
import { SalePaymentReplacement } from "./SalePaymentsEditor";
import { cashSessionMoveKind, openMoveDestinations } from "./paymentCashMove";
import { KeptProofs } from "./KeptProofs";
import { SaleCostPanel, WithoutCostCard } from "./ZeroCost";
import { IncomeByDay } from "./IncomeByDay";
import { FormalReports } from "./FormalReports";
import { SupportAccessCard } from "./SupportAccess";
import { productTenancyRequired } from "./productTenancy";
import { exportPath, exportFileName, type ExportFormat } from "./reportExport";
import {
  CloseCashModal,
  CodPending,
  ProofThumb,
  uploadProof,
  DayReports,
  PrintModal,
  SessionPrintButtons,
  StoreSettings,
  type Printing,
} from "./Tienda";
import { METHOD_LABEL } from "./Prints";
import {
  customerEditValue,
  customerPrivateDisplay,
  seesCustomerPii,
} from "./customer-display";
import {
  businessErrorMessage,
  managementQueryError,
  openCashBlindNote,
} from "./managementMessages";
import { passwordChangeError, passwordPolicyForRole } from "./passwordChange";
import "./passwordChange.css";
import "./fusion-caja-turnos.css";
import { IncentiveRates, MyIncentives } from "./Incentives";
import { CashierSurveySummary } from "./QuickQuestions";
import { DriveBackupCard } from "./DriveBackup";
import { AiUsageCard } from "./AiUsage";
import { readVisual, setVisual, withTransition } from "./impacto";
import { InventoryImportButton } from "./InventoryImport";
import { NcfSequenceSettings } from "./NcfSequenceSettings";
import { BranchSettings } from "./BranchSettings";
import {
  formatReportCell,
  isReportMoneyColumn,
  reportDisplayRows,
} from "./report-format";
import { EmptyIllustration } from "./EmptyIllustration";
import {
  applyPendingSaleReprice,
  conflictHelp,
  discardWithApproval,
  isPendingPriceConflict,
  retryMessage,
} from "./pendingSales";

type Column = {
  label: string;
  render: (row: any) => ReactNode;
  className?: string;
};
function QueryState({ query, children, english = false }: { query: any; children: ReactNode; english?: boolean }) {
  return (
    <BaseQueryState
      english={english}
      query={
        query.error
          ? { ...query, error: { status: query.error.status, message: managementQueryError(query.error) } }
          : query
      }
    >
      {children}
    </BaseQueryState>
  );
}
function DataTable({
  rows,
  columns,
  english = false,
  empty = "Todavía no hay registros",
  emptyDescription = "Revisa la búsqueda y los filtros, o registra un nuevo dato desde esta pantalla.",
  emptyIllustration,
  cards = false,
}: {
  rows: any[];
  columns: Column[];
  english?: boolean;
  empty?: string;
  emptyDescription?: string;
  emptyIllustration?: "inventario" | "reportes";
  /** En el celular cada fila es una tarjeta (sin desplazamiento horizontal). */
  cards?: boolean;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [rows.length]);
  const totalPages = Math.ceil(rows.length / 20);
  return rows.length ? (
    <>
      {/* G12: con desplazamiento horizontal, la tabla se recorre con teclado. */}
      <div
        className={"table-wrap" + (cards ? " table-cards" : "")}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.label} className={c.className}>
                  {c.label.toUpperCase()}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice((page - 1) * 20, page * 20).map((r, index) => (
              <tr key={r.id || r.sku || index}>
                {columns.map((c) => (
                  <td
                    key={c.label}
                    className={c.className}
                    data-label={c.label}
                  >
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="pagination">
          <span>
            {english ? `${rows.length} records · Page ${page} of ${totalPages}` : `${rows.length} registros · Página ${page} de ${totalPages}`}
          </span>
          <Button
            variant="ghost"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            {english ? "Previous" : "Anterior"}
          </Button>
          <Button
            variant="ghost"
            disabled={page === totalPages}
            onClick={() => setPage(page + 1)}
          >
            {english ? "Next" : "Siguiente"}
          </Button>
        </div>
      )}
    </>
  ) : (
    <Empty
      title={empty}
      description={emptyDescription}
      illustration={emptyIllustration ? <EmptyIllustration kind={emptyIllustration} /> : undefined}
    />
  );
}
function Heading({
  eyebrow = "TU NEGOCIO, CON CLARIDAD",
  title,
  caption,
  children,
}: {
  eyebrow?: string;
  title: string;
  caption: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{caption}</p>
      </div>
      <div className="heading-actions">{children}</div>
    </div>
  );
}
function Filter({
  value,
  onChange,
  placeholder = "Buscar…",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="table-search">
      <Search size={18} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </label>
  );
}
const requiredNumber = (key: string, label: string, initial = 0): Field => ({
  key,
  label,
  type: "number",
  required: true,
  min: 0,
  initial,
});
const paymentOptions = [
  { label: "Efectivo", value: "cash" },
  { label: "Tarjeta", value: "card" },
  { label: "Transferencia", value: "transfer" },
];

export function Catalog() {
  const en = useLanguage() === "en";
  const ct = (text: string) => catalogText(en, text);
  const user = useStore((s) => s.user)!;
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["catalog"], queryFn: loadCatalog });
  const cats = useQuery({
    queryKey: ["categories"],
    queryFn: () => api("/categories"),
  });
  // COM-03: el aviso de margen usa el mínimo de Ajustes (15 % si no se puede leer).
  const marginSettings = useQuery<any>({
    queryKey: ["settings"],
    queryFn: () => api("/settings"),
    retry: false,
  });
  const lowMargin = marginSettings.data?.lowMargin;
  const withMargin = (list: Field[]) => (values: Record<string, any>) =>
    list.map((f) =>
      f.key === "costAvg"
        ? { ...f, help: marginHint(values.price, values.costAvg, lowMargin, en) }
        : f,
    );
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [create, setCreate] = useState(false),
    [detail, setDetail] = useState<Product | null>(null),
    [matrix, setMatrix] = useState<Product | null>(null),
    [editing, setEditing] = useState<any>(null),
    [labels, setLabels] = useState<Product | null>(null);
  const [tab, setTab] = useState("General");
  const write = can(user.permissions, "catalog:write");
  // Misma búsqueda que la caja: código de barras, SKU de variante, sin acentos.
  const words = searchWords(search);
  const rows =
    query.data?.filter(
      (p) =>
        (!category || p.categoryId === category) &&
        matchesWords(productSearchText(p), words),
    ) || [];
  const fields: Field[] = [
    { key: "name", label: ct("Nombre del producto"), required: true },
    { key: "sku", label: "SKU", required: true },
    {
      key: "categoryId",
      label: ct("Categoría"),
      type: "select",
      required: true,
      options: cats.data?.map((c: any) => ({ label: c.name, value: c.id })),
    },
    { key: "brand", label: ct("Marca"), initial: "Norexos" },
    { key: "barcode", label: ct("Código de barras"), required: true },
    requiredNumber("price", ct("Precio de venta")),
    requiredNumber("costAvg", ct("Costo de entrada")),
    requiredNumber("minStock", ct("Stock mínimo"), 5),
    {
      key: "service",
      label: ct("Es un servicio (se vende sin existencia)"),
      type: "checkbox",
    },
    {
      key: "soldByUnit",
      label:
        "Se vende por unidad (sin decimales; desmárcalo para kg, lb o litro)",
      type: "checkbox",
      initial: true,
    },
    {
      key: "imageUrl",
      label: ct("URL de la foto"),
      initial: "/products/accessories.svg",
    },
    { key: "description", label: ct("Descripción"), type: "textarea" },
  ];
  return (
    <div className="catalog-screen">
      <CatalogPresentation
        products={rows}
        loading={query.isPending}
        failed={query.isError}
        onDetail={(p) => {
          setDetail(p);
          setTab("General");
        }}
      >
      <Heading
        title="Catálogo de productos"
        caption="Consulta productos, variantes, precios y existencias desde una sola vista."
      >
        {write && (
          <>
            <Button onClick={() => setCreate(true)}>
              <Plus size={17} />
              Nuevo producto
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                download(
                  "/catalog-template.xlsx",
                  "plantilla-productos.xlsx",
                ).catch(() =>
                  toast(
                    ct("No pudimos descargar la plantilla. Revisa tu conexión e inténtalo de nuevo."),
                    true,
                  ),
                )
              }
            >
              <Download size={16} />
              {ct("Plantilla")}
            </Button>
            <label className="button secondary">
              <Upload size={16} />
              {ct("Importar Excel")}
              <input
                type="file"
                accept=".xlsx"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    try {
                      const data = new FormData();
                      data.append("file", file);
                      const result = await api("/products/import", {
                        method: "POST",
                        body: data,
                      });
                      toast(en ? `${result.imported} products imported.` : `${result.imported} productos importados.`);
                      await client.invalidateQueries();
                    } catch {
                      toast(
                        ct("No pudimos importar el archivo. Revisa las columnas y los datos de la plantilla antes de volver a intentar."),
                        true,
                      );
                    }
                    e.target.value = "";
                  }
                }}
              />
            </label>
            {can(user.permissions, "inventory:import") && (
              <InventoryImportButton />
            )}

          </>
        )}
      </Heading>
      <section className="panel catalog-panel" aria-labelledby="catalog-list-title">
        <div className="panel-heading catalog-panel-heading">
          <div>
            <h2 id="catalog-list-title">Productos registrados</h2>
            <p>Busca por nombre, código o marca y revisa el estado del inventario.</p>
          </div>
          <Badge tone="violet">{rows.length} productos</Badge>
        </div>
        <div className="table-toolbar catalog-toolbar">
          <Filter
            value={search}
            onChange={setSearch}
            placeholder={ct("Buscar nombre, SKU o marca")}
          />
          <select
            aria-label={ct("Filtrar por categoría")}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">{ct("Todas las categorías")}</option>
            {cats.data?.map((c: any) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>

        </div>
        <QueryState query={query} english={en}>
          <DataTable
            cards
            rows={rows}
            empty={
              query.data?.length
                ? "No encontramos productos"
                : "Aún no tienes productos"
            }
            emptyDescription={
              query.data?.length
                ? "Revisa los filtros o agrega un producto con Nuevo producto."
                : "Crea tu primer producto con «Nuevo producto» o importa desde Excel."
            }
            columns={[
              {
                label: ct("Producto"),
                render: (p) => (
                  <div className="table-product">
                    <img
                      key={p.imageUrl}
                      src={p.imageUrl || "/products/accessories.svg"}
                      onError={(event) => handleCatalogImageError(event.currentTarget)}
                      alt="" loading="lazy" decoding="async"
                    />
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {p.sku} · {p.brand}
                      </small>
                    </div>
                  </div>
                ),
              },
              {
                label: ct("Categoría"),
                render: (p) => <Badge>{p.category.name}</Badge>,
              },
              { label: ct("Variantes"), render: (p) => p.variants.length },
              {
                label: ct("Precio"),
                render: (p) => formatMoney(p.variants[0]?.price || 0),
              },
              {
                label: "Stock",
                render: (p) => {
                  const stock = p.variants.reduce(
                    (a: number, v: any) => a + Number(v.stock),
                    0,
                  );
                  return (
                    <Badge
                      tone={stock <= Number(p.minStock) ? "warning" : "success"}
                    >
                      {stock} {en ? "units" : "unidades"}
                    </Badge>
                  );
                },
              },
              {
                label: ct("Acciones"),
                render: (p) => (
                  <div className="table-actions">
                    <button
                      aria-label={ct("Ver ") + p.name}
                      onClick={() => {
                        setDetail(p);
                        setTab("General");
                      }}
                    >
                      <Eye size={17} />
                    </button>
                    <button
                      aria-label={ct("Etiquetas de ") + p.name}
                      onClick={() => setLabels(p)}
                    >
                      <Printer size={17} />
                    </button>
                    {write && (
                      <button
                        aria-label={ct("Variantes de ") + p.name}
                        onClick={() => setMatrix(p)}
                      >
                        <Boxes size={17} />
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </QueryState>
      </section>
      </CatalogPresentation>
      {create && (
        <FormModal
          english={en}
          title={ct("Un nuevo producto para tu tienda")}
          fields={withMargin(fields)}
          onClose={() => setCreate(false)}
          onSubmit={(values) => {
            const { barcode, price, costAvg, service, ...data } = values;
            if (!service && !confirmMargin(price, costAvg))
              return Promise.reject(
                new Error("No se guardó: corrige el precio o confírmalo."),
              );
            return post("/products", {
              ...data,
              ...(service ? { unit: "servicio", minStock: 0 } : {}),
              variants: [{ sku: data.sku, barcode, price, costAvg }],
            });
          }}
        />
      )}
      {matrix && (
        <FormModal
          english={en}
          title={ct("Crear variantes · ") + matrix.name}
          fields={[
            {
              key: "attribute1",
              label: ct("Primer atributo"),
              initial: "talla",
              required: true,
            },
            {
              key: "values1",
              label: ct("Valores separados por coma"),
              initial: "S,M,L",
              required: true,
            },
            { key: "attribute2", label: ct("Segundo atributo"), initial: "color" },
            {
              key: "values2",
              label: ct("Valores separados por coma"),
              initial: "Negro,Azul",
            },
            requiredNumber("price", ct("Precio"), Number(matrix.variants[0].price)),
            requiredNumber(
              "costAvg",
              ct("Costo"),
              Number(matrix.variants[0].costAvg || 0),
            ),
          ]}
          onClose={() => setMatrix(null)}
          onSubmit={(values) =>
            !confirmMargin(values.price, values.costAvg)
              ? Promise.reject(
                  new Error("No se guardó: corrige el precio o confírmalo."),
                )
              : post("/products/" + matrix.id + "/variants", {
                  attributes: {
                    [values.attribute1]: values.values1
                      .split(",")
                      .map((v: string) => v.trim()),
                    ...(values.attribute2 && values.values2
                      ? {
                          [values.attribute2]: values.values2
                            .split(",")
                            .map((v: string) => v.trim()),
                        }
                      : {}),
                  },
                  price: values.price,
                  costAvg: values.costAvg,
                })
          }
        />
      )}
      <Modal
        closeLabel={en ? "Close" : "Cerrar"}
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.name || ct("Producto")}
        wide
      >
        <div className="tabs">
          {["General", "Variantes", "Lotes", "Kardex"].map((t) => (
            <button
              className={tab === t ? "active" : ""}
              key={t}
              onClick={() => setTab(t)}
            >
              {ct(t)}
            </button>
          ))}
        </div>
        {detail &&
          (tab === "General" ? (
            <div className="product-detail">
              <img src={detail.imageUrl} alt={detail.name} loading="lazy" decoding="async" />
              <div>
                <Badge tone="violet">{detail.category.name}</Badge>
                <h2>{detail.name}</h2>
                <p>
                  {detail.brand} · {detail.sku}
                </p>
                <p>
                  {ct("Stock mínimo")}: {detail.minStock} · {ct("Stock máximo")}:{" "}
                  {detail.maxStock}
                </p>
                <p>ITBIS: {detail.taxRate}%</p>
                {write && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setEditing({ type: "product", data: detail })
                    }
                  >
                    <Pencil size={16} />
                    {ct("Editar producto")}
                  </Button>
                )}
              </div>
            </div>
          ) : tab === "Variantes" ? (
            <DataTable
            english={en}
              rows={detail.variants}
              columns={[
                { label: ct("Variante"), render: (v) => attrLabel(v.attributes, en ? "Standard variant" : "Única") },
                {
                  label: ct("SKU / Código"),
                  render: (v) => (
                    <span>
                      {v.sku}
                      <small>{v.barcode}</small>
                    </span>
                  ),
                },
                { label: ct("Precio"), render: (v) => formatMoney(v.price) },
                { label: "Stock", render: (v) => v.stock },
                ...(can(user.permissions, "profit:read")
                  ? [
                      {
                        label: ct("Costo"),
                        render: (v: any) => formatMoney(v.costAvg),
                      },
                    ]
                  : []),
                {
                  label: ct("Acción"),
                  render: (v) =>
                    write && (
                      <button
                        className="text-link"
                        onClick={() => setEditing({ type: "variant", data: v })}
                      >
                        {ct("Editar precio")}
                      </button>
                    ),
                },
              ]}
            />
          ) : tab === "Lotes" ? (
            <DataTable
            english={en}
              rows={detail.variants.flatMap((v) =>
                (v.lots || []).map((l) => ({ ...l, sku: v.sku })),
              )}
              columns={[
                { label: "SKU", render: (l) => l.sku },
                { label: ct("Lote"), render: (l) => l.lotNumber },
                {
                  label: ct("Vencimiento"),
                  render: (l) =>
                    l.expiryDate ? dateLabel(l.expiryDate, en ? "en-US" : "es-DO") : ct("No aplica"),
                },
                { label: ct("Cantidad"), render: (l) => l.qty },
              ]}
            />
          ) : (
            <Kardex variantId={detail.variants[0].id} english={en} />
          ))}
      </Modal>
      {editing && (
        <FormModal
          english={en}
          title={
            editing.type === "product"
              ? ct("Editar producto")
              : ct("Editar variante y precio")
          }
          initial={editing.data}
          fields={
            editing.type === "product"
              ? [
                  { key: "name", label: "Nombre", required: true },
                  { key: "brand", label: "Marca" },
                  requiredNumber("minStock", "Stock mínimo"),
                  requiredNumber("maxStock", "Stock máximo"),
                  { key: "imageUrl", label: "Foto URL" },
                  {
                    key: "soldByUnit",
                    label: "Se vende por unidad (sin decimales)",
                    type: "checkbox",
                  },
                  { key: "active", label: "Producto activo", type: "checkbox" },
                ]
              : withMargin([
                  requiredNumber("price", ct("Precio")),
                  requiredNumber("costAvg", ct("Costo promedio")),
                  { key: "barcode", label: ct("Código de barras"), required: true },
                ])
          }
          onClose={() => setEditing(null)}
          onSubmit={async (data) => {
            if (
              editing.type === "variant" &&
              !confirmMargin(data.price, data.costAvg)
            )
              throw new Error("No se guardó: corrige el precio o confírmalo.");
            await mutate(
              "/" +
                (editing.type === "product" ? "products" : "variants") +
                "/" +
                editing.data.id,
              data,
              "PATCH",
            );
            setDetail(null);
          }}
        />
      )}
      <Modal
        closeLabel={en ? "Close" : "Cerrar"}
        open={!!labels}
        onClose={() => setLabels(null)}
        title={ct("Etiquetas de código de barras")}
      >
        <p>{ct("Imprime las etiquetas de cada variante.")}</p>
        <div className="barcode-labels receipt-only-on-print">
          {labels?.variants.map((v) => (
            <div className="barcode-label" key={v.id}>
              <strong>{labels.name}</strong>
              <small>{attrLabel(v.attributes, en ? "Standard variant" : "Única")}</small>
              <Barcode value={v.barcode} english={en} />
              <span>{v.barcode}</span>
              <b>{formatMoney(v.price)}</b>
            </div>
          ))}
        </div>
        <Button onClick={() => window.print()}>
          <Printer size={17} />
          {ct("Imprimir etiquetas")}
        </Button>
      </Modal>
    </div>
  );
}
export function Barcode({ value, english = false }: { value: string; english?: boolean }) {
  const patterns = [
    "nnnwwnwnn",
    "wnnwnnnnw",
    "nnwwnnnnw",
    "wnwwnnnnn",
    "nnnwwnnnw",
    "wnnwwnnnn",
    "nnwwwnnnn",
    "nnnwnnwnw",
    "wnnwnnwnn",
    "nnwwnnwnn",
    "wnnnnwnnw",
    "nnwnnwnnw",
    "wnwnnwnnn",
    "nnnnwwnnw",
    "wnnnwwnnn",
    "nnwnwwnnn",
    "nnnnnwwnw",
    "wnnnnwwnn",
    "nnwnnwwnn",
    "nnnnwwwnn",
    "wnnnnnnww",
    "nnwnnnnww",
    "wnwnnnnwn",
    "nnnnwnnww",
    "wnnnwnnwn",
    "nnwnwnnwn",
    "nnnnnnwww",
    "wnnnnnwwn",
    "nnwnnnwwn",
    "nnnnwnwwn",
    "wwnnnnnnw",
    "nwwnnnnnw",
    "wwwnnnnnn",
    "nwnnwnnnw",
    "wwnnwnnnn",
    "nwwnwnnnn",
    "nwnnnnwnw",
    "wwnnnnwnn",
    "nwwnnnwnn",
    "nwnwnwnnn",
    "nwnwnnnwn",
    "nwnnnwnwn",
    "nnnwnwnwn",
    "nwnnwnwnn",
  ];
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*";
  let x = 0;
  const bars: any[] = [];
  for (const c of "*" + value.toUpperCase() + "*") {
    const pattern = patterns[chars.indexOf(c)];
    if (!pattern) return <span>Código no imprimible en Code 39</span>;
    [...pattern].forEach((w, i) => {
      const width = w === "w" ? 3 : 1;
      if (i % 2 === 0)
        bars.push(
          <rect key={bars.length} x={x} y={0} width={width} height={40} />,
        );
      x += width;
    });
    x++;
  }
  return (
    <svg
      viewBox={`-10 0 ${x + 20} 40`}
      height="42"
      aria-label={(english ? "Barcode " : "Código de barras ") + value}
    >
      {bars}
    </svg>
  );
}
function Kardex({ variantId, english = false }: { variantId: string; english?: boolean }) {
  const t = (text: string) => inventoryText(text, english ? "en" : "es");
  const query = useQuery({
    queryKey: ["movements", variantId],
    queryFn: () => api("/inventory/movements?variantId=" + variantId),
  });
  return (
    <QueryState query={query} english={english}>
      <DataTable
        cards
        english={english}
        rows={query.data || []}
        empty={english ? "No stock movements" : undefined}
        emptyDescription={english ? "Recorded movements will appear here." : undefined}
        columns={[
          { label: t("Fecha"), render: (m) => dateLabel(m.createdAt, english ? "en-US" : "es-DO") },
          { label: t("Tipo"), render: (m) => <Badge>{m.type}</Badge> },
          { label: t("Cantidad"), render: (m) => m.qty },
          { label: t("Saldo"), render: (m) => m.balanceAfter },
          { label: t("Motivo"), render: (m) => m.reason },
        ]}
      />
    </QueryState>
  );
}

export function Inventory() {
  useInventoryAppearance();
  const inventoryLanguage = useLanguage();
  const translateInventory = (text: string) => inventoryText(text, inventoryLanguage);
  const user = useStore((s) => s.user)!;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["stock"],
    queryFn: () => api("/inventory/stock"),
  });
  const counts = useQuery({
    queryKey: ["counts"],
    queryFn: () => api("/inventory/counts"),
  });
  const warehouses = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => api("/inventory/warehouses"),
  });
  // N-1: la devolución a proveedor lleva proveedor y referencia.
  const adjustSuppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => api("/suppliers"),
  });
  const [search, setSearch] = useState(""),
    [mode, setMode] = useState("stock"),
    [adjust, setAdjust] = useState<any>(null),
    [count, setCount] = useState<any>(null),
    [kardex, setKardex] = useState<any>(null);
  const [warehouseView, setWarehouseView] = useState("all");
  const selectedWarehouse = (warehouses.data || []).find(
    (w: any) => w.id === warehouseView,
  );
  const storeWarehouseName =
    (warehouses.data || []).find((w: any) => w.kind === "store")?.name ||
    "Almacén vendible";
  const visibleStock = (v: any) =>
    selectedWarehouse
      ? selectedWarehouse.kind === "store"
        ? v.stock
        : v.warehouseStocks?.find(
            (s: any) => s.warehouseId === selectedWarehouse.id,
          )?.qty || "0"
      : v.stock;
  const countWarehouseId =
    selectedWarehouse?.id ||
    (warehouses.data || []).find((w: any) => w.kind === "store")?.id ||
    "";
  const stockAtWarehouse = (variant: any, id: string) => {
    const warehouse = (warehouses.data || []).find((w: any) => w.id === id);
    if (!warehouse || warehouse.kind === "store") return Number(variant.stock);
    return Number(
      variant.warehouseStocks?.find((stock: any) => stock.warehouseId === id)
        ?.qty ?? 0,
    );
  };
  const words = searchWords(search);
  const rows = (query.data || []).filter((v: any) =>
    matchesWords(productSearchText({ ...v.product, variants: [v] }), words),
  );
  return (
    <section className="fusion-inventory" aria-label={translateInventory("Inventario")}>
      <Heading
        eyebrow={inventoryLanguage === "en" ? "YOUR BUSINESS, WITH CLARITY" : "TU NEGOCIO, CON CLARIDAD"}
        title={translateInventory("Cada unidad, bajo control")}
        caption={translateInventory("El inventario correcto hace espacio para mejores decisiones.")}
      />
      {!query.isPending && !query.error && Array.isArray(query.data) && !warehouses.isPending && !warehouses.error && mode === "stock" && (
        <InventorySummary rows={rows} stock={visibleStock} en={inventoryLanguage === "en"} scope={selectedWarehouse?.name || (inventoryLanguage === "en" ? "In store" : "En Tienda")} />
      )}
      {user.role !== "seller" && can(user.permissions, "profit:read") && (
        <WithoutCostCard />
      )}
      <div className="panel">
        <label htmlFor="warehouse-view">{translateInventory("Almacén")}</label>
        <select
          id="warehouse-view"
          value={warehouseView}
          onChange={(e) => setWarehouseView(e.target.value)}
        >
          <option value="all">{translateInventory("Todos")}</option>
          {(warehouses.data || []).map((w: any) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <div className="table-toolbar">
          <div className="tabs">
            <button
              type="button"
              className={mode === "stock" ? "active" : ""}
              aria-pressed={mode === "stock"}
              onClick={() => setMode("stock")}
            >
              {translateInventory("Stock actual")}
            </button>
            <button
              type="button"
              className={mode === "counts" ? "active" : ""}
              aria-pressed={mode === "counts"}
              onClick={() => setMode("counts")}
            >
              {translateInventory("Conteos físicos")}
            </button>
          </div>
          <Filter
            value={search}
            onChange={setSearch}
            placeholder={translateInventory("Buscar producto o código")}
          />
        </div>
        <QueryState query={query} english={inventoryLanguage === "en"}>
          {mode === "stock" ? (
            <DataTable
              english={inventoryLanguage === "en"}
              cards
              rows={rows}
              empty="No encontramos artículos en el inventario"
              emptyIllustration="inventario"
              emptyDescription="Revisa la búsqueda o registra una entrada de mercancía."
              columns={[
                {
                  label: translateInventory("Producto / Variante"),
                  render: (v) => (
                    <InventoryProduct name={v.product.name} image={v.product.imageUrl}>
                      <small>
                        {v.sku} · {attrLabel(v.attributes, inventoryLanguage === "en" ? "Standard variant" : "Única")}
                      </small>
                    </InventoryProduct>
                  ),
                },
                { label: translateInventory("Precio"), render: (v) => formatMoney(v.price) },
                ...(can(user.permissions, "profit:read")
                  ? [
                      {
                        label: translateInventory("Costo"),
                        render: (v: any) => formatMoney(v.costAvg),
                      },
                    ]
                  : []),
                {
                  label: selectedWarehouse
                    ? "En " + selectedWarehouse.name
                    : "En " + storeWarehouseName,
                  render: (v) => (
                    <Badge
                      tone={
                        selectedWarehouse && !selectedWarehouse.sellable
                          ? "neutral"
                          : Number(v.stock) <= Number(v.product.minStock)
                            ? "warning"
                            : "success"
                      }
                    >
                      {visibleStock(v)} ·{" "}
                      {selectedWarehouse && !selectedWarehouse.sellable
                        ? "En almacén"
                        : Number(v.stock) <= Number(v.product.minStock)
                          ? "Stock bajo"
                          : "Disponible"}
                    </Badge>
                  ),
                },
                { label: translateInventory("Total"), render: (v) => v.totalStock },
                {
                  label: `Lote en ${storeWarehouseName}`,
                  render: (v) =>
                    v.lots.find((l: any) => Number(l.qty) > 0)?.lotNumber ||
                    translateInventory("Sin lote"),
                },
                {
                  label: translateInventory("Vencimiento"),
                  render: (v) => {
                    const lot = v.lots
                      .filter((l: any) => Number(l.qty) > 0 && l.expiryDate)
                      .sort(
                        (a: any, b: any) =>
                          +new Date(a.expiryDate) - +new Date(b.expiryDate),
                      )[0];
                    return lot ? dateLabel(lot.expiryDate, inventoryLanguage === "en" ? "en-US" : "es-DO") : translateInventory("No aplica");
                  },
                },
                {
                  label: translateInventory("Acciones"),
                  render: (v) => (
                    <div className="table-actions">
                      <button
                        className="text-link"
                        onClick={() => setAdjust(v)}
                      >
                        {translateInventory("Ajustar")}
                      </button>
                      <button className="text-link" onClick={() => setCount(v)}>
                        {translateInventory("Contar")}
                      </button>
                      <button
                        onClick={() => setKardex(v)}
                        aria-label={(inventoryLanguage === "en" ? "Stock ledger for " : "Kardex de ") + v.product.name}
                      >
                        <Eye size={17} />
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <QueryState query={counts} english={inventoryLanguage === "en"}>
              <DataTable
                english={inventoryLanguage === "en"}
                rows={counts.data || []}
                empty={translateInventory("Todavía no hay conteos físicos")}
                emptyDescription={translateInventory("Pulsa Contar junto a un artículo para registrar su existencia real.")}
                columns={[
                  { label: translateInventory("Fecha"), render: (c) => dateLabel(c.createdAt, inventoryLanguage === "en" ? "en-US" : "es-DO") },
                  { label: translateInventory("Artículos"), render: (c) => c.items.length },
                  {
                    label: translateInventory("Estado"),
                    render: (c) => (
                      <Badge
                        tone={c.status === "applied" ? "success" : "warning"}
                      >
                        {c.status === "applied" ? translateInventory("Aplicado") : translateInventory("Pendiente")}
                      </Badge>
                    ),
                  },
                  {
                    label: translateInventory("Acción"),
                    render: (c) =>
                      c.status === "pending" &&
                      can(user.permissions, "sale:manage") && (
                        <Button
                          variant="secondary"
                          onClick={async () => {
                            try {
                              await post(
                                "/inventory/counts/" + c.id + "/apply",
                                {},
                              );
                              await client.invalidateQueries();
                              toast("Conteo aprobado y aplicado.");
                            } catch {
                              toast(
                                "No pudimos aprobar el conteo. Revisa los datos y tu conexión antes de volver a intentar.",
                                true,
                              );
                            }
                          }}
                        >
                          {translateInventory("Aprobar ajuste")}
                        </Button>
                      ),
                  },
                ]}
              />
            </QueryState>
          )}
        </QueryState>
      </div>
      {!query.isPending && !query.error && Array.isArray(query.data) && !warehouses.isPending && !warehouses.error && mode === "stock" && (
        <div className="inventory-insights">
          <InventoryAlerts rows={rows} stock={visibleStock} en={inventoryLanguage === "en"} scope={selectedWarehouse?.name || (inventoryLanguage === "en" ? "In store" : "En Tienda")} onInspect={setKardex} />
          <InventoryMovements en={inventoryLanguage === "en"} />
        </div>
      )}
      <WarehousesPanel rows={rows} warehouseId={warehouseView} />
      {adjust && (
        <FormModal
          english={inventoryLanguage === "en"}
          title={translateInventory("Ajustar") + " · " + adjust.product.name}
          fields={[
            {
              key: "warehouseId",
              label: translateInventory("Almacén"),
              type: "select",
              required: true,
              initial: countWarehouseId,
              options: (warehouses.data || []).map((w: any) => ({
                label: w.name,
                value: w.id,
              })),
            },
            {
              ...requiredNumber("qty", translateInventory("Cantidad (+ entrada / − salida)")),
              min: -100000,
              initial: 1,
            },
            {
              key: "type",
              label: translateInventory("Tipo"),
              type: "select",
              initial: "adjustment",
              options: [
                { label: translateInventory("Ajuste"), value: "adjustment" },
                { label: translateInventory("Merma"), value: "waste" },
                { label: translateInventory("Devolución a proveedor"), value: "supplier_return" },
              ],
            },
            {
              key: "supplierId",
              label: translateInventory("Proveedor (solo en devolución a proveedor)"),
              type: "select",
              options: (adjustSuppliers.data || []).map((x: any) => ({
                label: x.name,
                value: x.id,
              })),
            },
            {
              key: "reference",
              label:
                translateInventory("Referencia de la devolución (documento o nota de crédito)"),
            },
            // Un lote existente sirve para sacar o para sumar sin repetir
            // número ni vencimiento; sólo un lote nuevo los pide, y el
            // vencimiento sólo si la categoría lo exige.
            ...(adjust.lots.length
              ? [
                  {
                    key: "lotId",
                    label: "Lote existente (salida o entrada a ese lote)",
                    type: "select" as const,
                    options: adjust.lots.map((l: any) => ({
                      label: l.lotNumber + " · " + l.qty + " unidades",
                      value: l.id,
                    })),
                  },
                ]
              : []),
            ...(adjust.product.category?.requiresLot ||
            adjust.product.category?.requiresExpiry
              ? [{ key: "lotNumber", label: "Lote nuevo de entrada" }]
              : []),
            ...(adjust.product.category?.requiresExpiry
              ? [
                  {
                    key: "expiryDate",
                    label: "Vencimiento del lote nuevo",
                    type: "date" as const,
                  },
                ]
              : []),
            {
              key: "reason",
              label: translateInventory("Motivo"),
              required: true,
              type: "textarea",
            },
          ]}
          onClose={() => setAdjust(null)}
          onSubmit={(data) =>
            post("/inventory/adjustments", {
              ...data,
              variantId: adjust.id,
              lotId: data.lotId || undefined,
              lotNumber: data.lotNumber || undefined,
              supplierId:
                data.type === "supplier_return"
                  ? data.supplierId || undefined
                  : undefined,
              reference:
                data.type === "supplier_return"
                  ? data.reference || undefined
                  : undefined,
              expiryDate: data.expiryDate
                ? new Date(data.expiryDate + "T23:59:59-04:00").toISOString()
                : undefined,
            })
          }
        />
      )}
      {count && (
        <FormModal
          english={inventoryLanguage === "en"}
          title={translateInventory("Conteo físico") + " · " + count.product.name}
          fields={[
            {
              key: "warehouseId",
              label: translateInventory("Almacén"),
              type: "select",
              required: true,
              initial:
                selectedWarehouse?.id ||
                (warehouses.data || []).find((w: any) => w.kind === "store")
                  ?.id ||
                "",
              options: (warehouses.data || []).map((w: any) => ({
                label: w.name,
                value: w.id,
              })),
            },
            // Suplementos y maquillaje: se cuenta cada lote por separado.
            ...(count.product.category?.requiresLot
              ? [
                  {
                    key: "lotId",
                    label: "Lote que contaste",
                    type: "select" as const,
                    required: true,
                    options: count.lots.map((l: any) => ({
                      label: l.lotNumber,
                      value: l.id,
                    })),
                  },
                ]
              : []),
            requiredNumber(
              "counted",
              "Cantidad contada",
              count.product.category?.requiresLot
                ? 0
                : stockAtWarehouse(count, countWarehouseId),
            ),
          ]}
          onFieldChange={(key, value, values) =>
            key === "lotId"
              ? {
                  ...values,
                  counted: Number(
                    count.lots.find((l: any) => l.id === value)?.qty ?? 0,
                  ),
                }
              : key === "warehouseId" && !count.product.category?.requiresLot
                ? { ...values, counted: stockAtWarehouse(count, String(value)) }
                : undefined
          }
          onClose={() => setCount(null)}
          onSubmit={(data) =>
            post("/inventory/counts", {
              warehouseId: data.warehouseId,
              items: [
                {
                  variantId: count.id,
                  lotId: data.lotId || undefined,
                  counted: data.counted,
                },
              ],
            })
          }
        />
      )}
      <Modal
        open={!!kardex}
        onClose={() => setKardex(null)}
        title={(inventoryLanguage === "en" ? "Stock ledger · " : "Kardex · ") + (kardex?.product.name || "")}
        wide
      >
        {kardex && <Kardex variantId={kardex.id} english={inventoryLanguage === "en"} />}
      </Modal>
    </section>
  );
}

export function Purchases() {
  const en = useLanguage() === "en";
  const ot = (text: string) => operacionesText(en, text);
  // La API no envía el total de la orden a quien no ve costos (F2).
  const seesCost = can(useStore((s) => s.user)!.permissions, "profit:read");
  const orders = useQuery({
    queryKey: ["orders"],
    queryFn: () => api("/purchase-orders"),
  });
  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => api("/suppliers"),
  });
  const products = useQuery({ queryKey: ["catalog"], queryFn: loadCatalog });
  const variants =
    products.data?.flatMap((p) =>
      p.variants.map((v) => ({ ...v, name: p.name })),
    ) || [];
  const [tab, setTab] = useState("orders"),
    [newSupplier, setNewSupplier] = useState(false),
    [create, setCreate] = useState(false),
    [receive, setReceive] = useState<any>(null),
    [paySupplier, setPaySupplier] = useState<any>(null);
  return (
    <OperationsPresentation area="purchases">
      <Heading
        eyebrow={ot("TU NEGOCIO, CON CLARIDAD")}
        title={ot("Compras")}
        caption={ot("Gestión de órdenes de compra, recepciones y proveedores.")}
      >
        <Button variant="secondary" onClick={() => setNewSupplier(true)}>
          <Plus size={16} />
          {ot("Proveedor")}
        </Button>
        <Button onClick={() => setCreate(true)}>
          <Plus size={17} />
          {ot("Orden de compra")}
        </Button>
      </Heading>
      <div className="panel">
        <div className="table-toolbar">
          <div className="tabs">
            <button
              className={tab === "orders" ? "active" : ""}
              onClick={() => setTab("orders")}
            >
              {ot("Órdenes")}
            </button>
            <button
              className={tab === "suppliers" ? "active" : ""}
              onClick={() => setTab("suppliers")}
            >
              {ot("Proveedores")}
            </button>
            <button
              className={tab === "receipts" ? "active" : ""}
              onClick={() => setTab("receipts")}
            >
              {ot("Recepciones")}
            </button>
          </div>
        </div>
        {tab === "receipts" ? (
          <ReceiptHistory />
        ) : tab === "orders" ? (
          <QueryState english={en} query={orders}>
            <DataTable english={en}
              rows={orders.data || []}
              empty={ot("Todavía no hay órdenes de compra")}
              emptyDescription={ot("Crea una Orden de compra para registrar tu próxima compra.")}
              columns={[
                { label: ot("Orden"), render: (o) => <strong>{o.number}</strong> },
                {
                  label: ot("Proveedor"),
                  render: (o) =>
                    suppliers.data?.find((s: any) => s.id === o.supplierId)
                      ?.name || ot("Proveedor"),
                },
                { label: ot("Fecha"), render: (o) => dateLabel(o.createdAt, en ? "en-US" : "es-DO") },
                { label: ot("Artículos"), render: (o) => o.items.length },
                ...(seesCost
                  ? [
                      {
                        label: ot("Total"),
                        className: "operations-money",
                        render: (o: any) => formatMoney(o.total),
                      },
                    ]
                  : []),
                {
                  label: ot("Estado"),
                  render: (o) => (
                    <Badge
                      tone={o.status === "received" ? "success" : "warning"}
                    >
                      {{
                        ordered: ot("Por recibir"),
                        partial: ot("Parcial"),
                        received: ot("Recibida"),
                      }[o.status as string] || o.status}
                    </Badge>
                  ),
                },
                {
                  label: ot("Acción"),
                  render: (o) =>
                    o.status !== "received" && (
                      <Button variant="secondary" onClick={() => setReceive(o)}>
                        <ArrowDownToLine size={16} />
                        {ot("Recibir")}
                      </Button>
                    ),
                },
              ]}
            />
          </QueryState>
        ) : (
          <QueryState english={en} query={suppliers}>
            <DataTable english={en}
              rows={suppliers.data || []}
              empty={ot("Todavía no hay proveedores")}
              emptyDescription={ot("Pulsa Proveedor para registrar quién te vende la mercancía.")}
              columns={[
                {
                  label: ot("Proveedor"),
                  render: (s) => <strong>{s.name}</strong>,
                },
                { label: "RNC", render: (s) => s.legalId || "—" },
                {
                  label: ot("Contacto"),
                  render: (s) => (
                    <span>
                      {s.phone}
                      <small>{s.email}</small>
                    </span>
                  ),
                },
                {
                  label: ot("Plazo de pago"),
                  render: (s) => s.paymentTermsDays + ot(" días"),
                },
                { label: ot("Entrega"), render: (s) => s.leadTimeDays + ot(" días") },
                {
                  label: ot("Acción"),
                  render: (s) => (
                    <Button
                      variant="secondary"
                      // D-M4: una clave por formulario; un reintento no
                      // duplica el pago.
                      onClick={() =>
                        setPaySupplier({
                          ...s,
                          operationId: crypto.randomUUID(),
                        })
                      }
                    >
                      {ot("Registrar pago")}
                    </Button>
                  ),
                },
              ]}
            />
          </QueryState>
        )}
      </div>
      {newSupplier && (
        <FormModal english={en}
          title={ot("Nuevo proveedor")}
          fields={[
            { key: "name", label: ot("Nombre"), required: true },
            { key: "legalId", label: ot("RNC / identificación") },
            { key: "phone", label: ot("Teléfono") },
            { key: "email", label: ot("Correo"), type: "email" },
            requiredNumber("paymentTermsDays", ot("Plazo de pago (días)"), 30),
            requiredNumber("leadTimeDays", ot("Tiempo de entrega (días)"), 7),
          ]}
          onClose={() => setNewSupplier(false)}
          onSubmit={(data) => post("/suppliers", data)}
        />
      )}
      {create && (
        <PurchaseEditor
          suppliers={suppliers.data || []}
          variants={variants}
          onClose={() => setCreate(false)}
        />
      )}
      {receive && (
        <ReceiptEditor
          order={receive}
          variants={variants}
          onClose={() => setReceive(null)}
        />
      )}
      {paySupplier && (
        <FormModal english={en}
          title={ot("Pago · ") + paySupplier.name}
          fields={[
            { ...requiredNumber("amount", ot("Monto del pago")), min: 0.01 },
            {
              key: "method",
              label: ot("Método"),
              type: "select",
              required: true,
              initial: "transfer",
              options: paymentOptions.map((option) => ({ ...option, label: ot(option.label) })),
            },
            { key: "reference", label: ot("Referencia") },
          ]}
          onClose={() => setPaySupplier(null)}
          onSubmit={(data) =>
            post("/supplier-payments", {
              ...data,
              supplierId: paySupplier.id,
              operationId: paySupplier.operationId,
            })
          }
        />
      )}
    </OperationsPresentation>
  );
}
export function Expenses() {
  const en = useLanguage() === "en";
  const ot = (text: string) => operacionesText(en, text);
  const query = useQuery({
    queryKey: ["expenses"],
    queryFn: () => api("/expenses"),
  });
  const cats = useQuery({
    queryKey: ["expense-categories"],
    queryFn: () => api("/expense-categories"),
  });
  // D-M4: la clave del formulario abierto (un reintento no duplica el gasto).
  const [create, setCreate] = useState<string | false>(false),
    [budget, setBudget] = useState<any>(null),
    [voiding, setVoiding] = useState<any>(null);
  const client = useQueryClient();
  const month = today().slice(0, 7);
  const rows = query.data || [];
  return (
    <OperationsPresentation area="expenses">
      <Heading
        eyebrow={ot("TU NEGOCIO, CON CLARIDAD")}
        title={ot("Gastos")}
        caption={ot("Control y presupuesto de gastos operativos.")}
      >
        <Button onClick={() => setCreate(crypto.randomUUID())}>
          <Plus size={17} />
          {ot("Registrar gasto")}
        </Button>
      </Heading>
      <div className="budget-grid">
        {cats.data?.slice(0, 4).map((c: any) => {
          const used = rows
            .filter(
              (e: any) => e.categoryId === c.id && e.date.startsWith(month),
            )
            .reduce((a: number, e: any) => a + Number(e.amount), 0);
          const percent = Number(c.monthlyBudget)
            ? (used / Number(c.monthlyBudget)) * 100
            : 0;
          return (
            <div className="panel budget-card" key={c.id}>
              <div>
                <strong>{c.name}</strong>
                <button
                  className="icon-button"
                  aria-label={ot("Editar presupuesto de ") + c.name}
                  onClick={() => setBudget(c)}
                >
                  <Pencil size={16} />
                </button>
              </div>
              <h2>{formatMoney(used)}</h2>
              <small>{ot("de")} {formatMoney(c.monthlyBudget)} {ot("este mes")}</small>
              <div className="progress-track">
                <div
                  style={{
                    width: Math.min(100, percent) + "%",
                    background:
                      percent >= 100
                        ? "#ef4444"
                        : percent >= 80
                          ? "#f59e0b"
                          : "#7c3aed",
                  }}
                />
              </div>
              <Badge tone={percent >= 80 ? "warning" : "violet"}>
                {percent.toFixed(0)}% {ot("del presupuesto")}
              </Badge>
            </div>
          );
        })}
      </div>
      <div className="panel">
        <QueryState english={en} query={query}>
          <DataTable english={en}
            empty={ot("Todavía no hay registros")}
            emptyDescription={ot("Revisa la búsqueda y los filtros, o registra un nuevo dato desde esta pantalla.")}
            rows={rows}
            columns={[
              { label: ot("Fecha"), render: (e) => dateLabel(e.date, en ? "en-US" : "es-DO") },
              {
                label: ot("Descripción"),
                render: (e) => (
                  <span>
                    <strong>{e.description}</strong>
                    {e.recurring && <small>{ot("Marcado recurrente")}</small>}
                  </span>
                ),
              },
              {
                label: ot("Categoría"),
                render: (e) => <Badge>{e.category.name}</Badge>,
              },
              {
                label: ot("Método"),
                render: (e) =>
                  paymentOptions.find((p) => p.value === e.method)?.label && ot(paymentOptions.find((p) => p.value === e.method)!.label),
              },
              { label: ot("Monto"), className: "operations-money", render: (e) => formatMoney(e.amount) },
              {
                label: ot("Comprobante"),
                render: (e) =>
                  e.ncf ? (
                    <span>
                      <strong>{e.ncf}</strong>
                      <small>ITBIS: {formatMoney(e.itbis ?? 0)}</small>
                    </span>
                  ) : e.receiptUrl ? (
                    ot("Comprobante anterior sin datos fiscales")
                  ) : (
                    ot("Sin comprobante")
                  ),
              },
              {
                label: ot("Acción"),
                render: (e) => (
                  <button
                    className="text-link danger-text"
                    onClick={() => setVoiding(e)}
                  >
                    {ot("Anular")}
                  </button>
                ),
              },
            ]}
          />
        </QueryState>
      </div>
      {create && (
        <FormModal english={en}
          title={ot("Registrar un gasto")}
          fields={(values) => {
            const withDocument = Boolean(
              values.receiptUrl?.trim() ||
              values.ncf?.trim() ||
              (values.itbis ?? "") !== "",
            );
            return [
              { key: "description", label: ot("Descripción"), required: true },
              {
                key: "categoryId",
                label: ot("Categoría"),
                type: "select",
                required: true,
                options: cats.data?.map((c: any) => ({
                  label: c.name,
                  value: c.id,
                })),
              },
              { ...requiredNumber("amount", ot("Monto")), min: 0.01 },
              {
                key: "date",
                label: ot("Fecha"),
                type: "date",
                initial: today(),
                required: true,
              },
              {
                key: "method",
                label: ot("Método"),
                type: "select",
                initial: "transfer",
                options: paymentOptions.map((option) => ({
                  ...option,
                  label: ot(option.label),
                })),
                required: true,
              },
              { key: "receiptUrl", label: ot("URL del comprobante (opcional)") },
              {
                key: "ncf",
                label: ot("NCF del comprobante"),
                required: withDocument,
                help: ot("Si registras un comprobante, indica también el ITBIS facturado."),
              },
              {
                key: "itbis",
                label: ot("ITBIS del comprobante"),
                inputMode: "decimal",
                pattern: "[0-9]+([.][0-9]{1,2})?",
                required: withDocument,
                help: ot("Escribe 0 cuando el comprobante no facture ITBIS."),
              },
              {
                key: "recurring",
                label: ot("Marcar como recurrente mensual"),
                type: "checkbox",
              },
            ];
          }}
          onClose={() => setCreate(false)}
          onSubmit={(data) =>
            post("/expenses", {
              ...data,
              // Vacío no equivale a cero; la API exige el dato si hay comprobante.
              itbis: data.itbis === "" ? undefined : Number(data.itbis),
              operationId: create,
              date: new Date(data.date + "T12:00:00-04:00").toISOString(),
            })
          }
        />
      )}
      {budget && (
        <FormModal english={en}
          title={ot("Presupuesto · ") + budget.name}
          fields={[
            requiredNumber(
              "monthlyBudget",
              ot("Presupuesto mensual"),
              Number(budget.monthlyBudget),
            ),
          ]}
          onClose={() => setBudget(null)}
          onSubmit={(data) =>
            mutate("/expense-categories/" + budget.id, data, "PATCH")
          }
        />
      )}
      {voiding && (
        <ConfirmModal english={en}
          title={ot("Anular gasto")}
          description={ot("El gasto queda conservado en la bitácora y sale de los totales.")}
          confirmLabel={ot("Confirmar")}
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            await post("/expenses/" + voiding.id + "/void", { reason });
            await client.invalidateQueries();
            toast(ot("Gasto anulado."));
          }}
        />
      )}
    </OperationsPresentation>
  );
}

// 05-B2: el tipo de alerta en español (antes «offline conflict», «low
// stock»…). Un tipo nuevo sin etiqueta se muestra legible igual.
const ALERT_TYPE_LABEL: Record<string, string> = {
  offline_conflict: "Venta sin conexión",
  receivable: "Por cobrar",
  credit_reminder: "Créditos por cobrar",
  gv_cash_open_night: "Caja GV abierta de noche",
  gv_day_no_close: "Día de GV sin cierre",
  cash_difference: "Diferencia de caja",
  return_waste: "Merma por devolución",
  expense_budget: "Presupuesto de gastos",
  expired: "Vencido",
  expiring: "Por vencer",
  low_margin: "Margen bajo",
  low_sales: "Ventas bajas",
  low_stock: "Stock bajo",
  negative_stock: "Stock negativo",
  no_movement: "Sin movimiento",
  out_of_stock: "Agotado",
  overstock: "Exceso de stock",
  unusual_discount: "Descuento inusual",
  sale_void_request: "Solicitud de anulación",
  zero_cost_sale: "Venta sin costo",
  return_cash_high: "Devolución en efectivo alta",
  shortfall_week: "Faltantes acumulados",
  expense_high: "Gasto alto",
  card_zero_close: "Cierre con tarjeta en cero",
};
const alertTypeLabel = (type: string) =>
  ALERT_TYPE_LABEL[type] ?? type.replaceAll("_", " ");

export function Cash() {
  const user = useStore((s) => s.user)!;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["cash-sessions"],
    queryFn: () => api("/cash-sessions"),
  });
  // 05-A2: gerencia ve en este equipo las ventas guardadas de toda su
  // sucursal (antes sólo las suyas, que eran ninguna); la cajera, las suyas.
  // 05-M3: es una consulta local (IndexedDB): sin internet también corre.
  const manages = can(user.permissions, "sale:manage");
  const pending = useQuery({
    queryKey: ["pending-sales", user.id, manages],
    queryFn: () =>
      manages
        ? localDB.sales.filter((s) => s.branchId === user.branchId).toArray()
        : localDB.sales.where("userId").equals(user.id).toArray(),
    refetchInterval: 5000,
    networkMode: "always",
  });
  const customers = useQuery({
    queryKey: ["customers"],
    queryFn: () => api("/customers"),
  });
  const [open, setOpen] = useState(false),
    // D-M4: la clave del formulario abierto (un reintento no duplica).
    [movement, setMovement] = useState<string | false>(false),
    [closing, setClosing] = useState<any>(null),
    [discarding, setDiscarding] = useState<any>(null),
    [printing, setPrinting] = useState<Printing>(null),
    [printSession, setPrintSession] = useState<string>(),
    [autoPrint, setAutoPrint] = useState(false);
  // Fondo sugerido: lo dejado en el último cierre de la propia persona.
  const suggestion = useQuery({
    queryKey: ["opening-suggestion"],
    queryFn: () => api("/cash-sessions/opening-suggestion"),
    enabled: open,
  });
  const active = query.data?.find(
    (s: any) => !s.closedAt && s.userId === user.id,
  );
  const canSeeExpected =
    can(user.permissions, "profit:read") ||
    can(user.permissions, "sale:manage");
  const elsewhere = cashOnOtherDevice(active);
  const repricePending = async (sale: any) => {
    const [products, promotions, settings] = await Promise.all([
      loadCatalog(),
      api<any[]>("/promotions"),
      api<any>("/settings"),
    ]);
    const applied = await applyPendingSaleReprice(
      sale,
      products,
      promotions,
      settings.taxIncluded !== false,
      {
        recordResolution: (body) => post("/sales/offline-resolution", body),
        updateLocal: (id, changes) => localDB.sales.update(id, changes),
        syncOne: async (input) => {
          const result = await post("/sales/sync", { sales: [input] });
          return result.results[0];
        },
        deleteLocal: (id) => localDB.sales.delete(id),
      },
    );
    await client.invalidateQueries({ queryKey: ["pending-sales"] });
    toast(
      applied.synced.status === "synced"
        ? "Precios actualizados y venta sincronizada."
        : applied.synced.status === "retry"
          ? "Precios actualizados. " + retryMessage(1)
          : "Precios actualizados. La venta sigue pendiente de revisión.",
      applied.synced.status !== "synced",
    );
  };
  return (
    <div className="cash-page fusion-cash-turnos">
      <Heading
        title="Una caja que siempre cuadra"
        caption="Abre el día con claridad. Ciérralo con tranquilidad."
      >
        {!active ? (
          <Button onClick={() => setOpen(true)}>
            <Wallet size={17} />
            Abrir caja
          </Button>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={elsewhere}
              title={
                elsewhere
                  ? "Traslada la caja a este equipo para registrar movimientos."
                  : undefined
              }
              onClick={() => setMovement(crypto.randomUUID())}
            >
              <Plus size={17} />
              Movimiento
            </Button>
            <Button onClick={() => setClosing(active)}>Cerrar y arquear</Button>
          </>
        )}
      </Heading>
      {elsewhere && <CashElsewhere session={active} />}
      {active && canSeeExpected ? (
        <div className="cash-overview">
          <div className="cash-main">
            <Badge tone="success">Caja abierta</Badge>
            <h2>{active.registerName ?? active.registerId}</h2>
            <p>
              Desde{" "}
              {new Date(active.openedAt).toLocaleString("es-DO", {
                timeZone: "America/Santo_Domingo",
              })}
            </p>
            <strong>{formatMoney(active.expected.cash)}</strong>
            <span>Efectivo esperado</span>
            <small>
              Sólo lo que entró a esta gaveta. Las ventas a crédito y lo
              «Recibido por la dueña» salen en Reportes pero no aquí; por eso
              los totales pueden ser distintos sin que haya descuadre.
            </small>
          </div>
          <div className="panel cash-methods">
            <div>
              <span>Apertura</span>
              <strong>{formatMoney(active.openingAmount)}</strong>
            </div>
            <div>
              <span>Tarjeta esperada</span>
              <strong>{formatMoney(active.expected.card)}</strong>
            </div>
            <div>
              <span>Transferencia esperada</span>
              <strong>{formatMoney(active.expected.transfer)}</strong>
            </div>
            <div>
              <span>Movimientos de efectivo</span>
              <strong>{active.expected.movements.length}</strong>
            </div>
          </div>
        </div>
      ) : active ? (
        <div className="panel">
          <Badge tone="success">Caja abierta</Badge>
          <h2>{active.registerName ?? active.registerId}</h2>
          <p>{openCashBlindNote(false)}</p>
        </div>
      ) : (
        <div className="panel">
          <Empty
            title="Tu día empieza con una caja abierta"
            description="Registra el fondo inicial para comenzar a vender."
            action={
              <Button onClick={() => setOpen(true)}>Abrir mi caja</Button>
            }
          />
        </div>
      )}
      <MyIncentives />
      {can(user.permissions, "sale:write") && <CodPending session={active} />}
      {!!pending.data?.length && (
        <section className="panel pending-panel">
          <div className="panel-heading">
            <div>
              <h2>Ventas guardadas en este dispositivo</h2>
              <p>
                Conservadas hasta recibir confirmación del servidor. Si una
                requiere revisión, la cajera la reintenta y gerencia la puede
                descartar con su PIN.
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const result = await syncSales();
                  await client.invalidateQueries();
                  toast(
                    `${result.synced} sincronizadas · ${result.conflicts} requieren revisión` +
                      (result.retry
                        ? ` · ${result.retry} por reintentar.`
                        : "."),
                  );
                } catch (e: any) {
                  toast(e.message, true);
                }
              }}
            >
              <RefreshCw size={17} />
              Sincronizar
            </Button>
          </div>
          <DataTable
            rows={pending.data}
            columns={[
              { label: "Recibo", render: (s) => s.receipt.number },
              ...(manages
                ? [
                    {
                      label: "Cobró",
                      render: (s: any) =>
                        s.userId === user.id
                          ? user.name
                          : (s.userName ?? "Otra persona de este equipo"),
                    },
                  ]
                : []),
              { label: "Monto", render: (s) => formatMoney(s.receipt.total) },
              {
                label: "Estado",
                render: (s) => (
                  <Badge tone={s.status === "conflict" ? "danger" : "warning"}>
                    {s.status === "conflict"
                      ? "Requiere revisión"
                      : "Pendiente"}
                  </Badge>
                ),
              },
              {
                label: "Detalle",
                render: (s) => (
                  <>
                    {s.message || "Esperando conexión"}
                    {s.status === "conflict" && (
                      <small className="pending-sale-help">
                        {s.userId === user.id
                          ? conflictHelp(s.message)
                          : "Sólo " +
                            (s.userName ?? "quien la cobró") +
                            " puede reintentarla desde su sesión. Si no se puede cobrar, descártala."}
                      </small>
                    )}
                  </>
                ),
              },
              {
                label: "Acción",
                render: (s) => {
                  if (s.status !== "conflict") return null;
                  const priceConflict = isPendingPriceConflict(s.message);
                  const own = s.userId === user.id;
                  return (
                    <div className="pending-sale-actions">
                      {own && !s.input.customerId && (
                        <select
                          aria-label={`Cliente para el recibo ${s.receipt.number}`}
                          defaultValue=""
                          onChange={async (event) => {
                            const customerId = event.target.value;
                            if (!customerId) return;
                            const input = { ...s.input, customerId };
                            await localDB.sales.update(s.id, {
                              input,
                              status: "pending",
                              message: undefined,
                            });
                            await client.invalidateQueries({
                              queryKey: ["pending-sales"],
                            });
                            toast(
                              "Cliente asociado. Venta lista para sincronizar.",
                            );
                          }}
                        >
                          <option value="">Asociar cliente…</option>
                          {(customers.data || []).map((customer: any) => (
                            <option key={customer.id} value={customer.id}>
                              {customer.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {own && priceConflict && (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            repricePending(s).catch((error: any) =>
                              toast(error.message, true),
                            )
                          }
                        >
                          Actualizar precios y reintentar
                        </Button>
                      )}
                      {own && s.input.customerId && !priceConflict && (
                        <Button
                          variant="secondary"
                          onClick={async () => {
                            await localDB.sales.update(s.id, {
                              status: "pending",
                              message: undefined,
                            });
                            // 05-A2: reintenta ya, no al próximo
                            // «Sincronizar»: la cajera ve el resultado.
                            try {
                              const result = await syncSales();
                              toast(
                                result.conflicts
                                  ? "La venta sigue requiriendo revisión."
                                  : result.synced
                                    ? "Venta sincronizada."
                                    : result.retry
                                      ? retryMessage(result.retry)
                                      : "Lista para reintentar al volver la conexión.",
                                result.conflicts > 0 || result.retry > 0,
                              );
                            } catch (e: any) {
                              toast(e.message, true);
                            }
                            await client.invalidateQueries({
                              queryKey: ["pending-sales"],
                            });
                          }}
                        >
                          Reintentar
                        </Button>
                      )}
                      <Button variant="danger" onClick={() => setDiscarding(s)}>
                        {manages ? "Descartar" : "Descartar con PIN de gerente"}
                      </Button>
                    </div>
                  );
                },
              },
            ]}
          />
        </section>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Historial de cajas</h2>
            <p>Un registro claro de cada jornada.</p>
          </div>
        </div>
        <DayReports onPrint={setPrinting} />
        <QueryState query={query}>
          <DataTable
            rows={query.data || []}
            columns={[
              ...(can(user.permissions, "sale:manage")
                ? [
                    {
                      label: "Cajero",
                      render: (s: any) => <strong>{s.userName ?? "—"}</strong>,
                    },
                  ]
                : []),
              {
                label: "Equipo",
                render: (s) => (
                  <strong>{s.registerName ?? s.registerId}</strong>
                ),
              },
              { label: "Apertura", render: (s) => dateLabel(s.openedAt) },
              {
                label: "Estado",
                render: (s) => (
                  <Badge tone={s.closedAt ? "neutral" : "success"}>
                    {s.closedAt ? "Cerrada" : "Abierta"}
                  </Badge>
                ),
              },
              {
                label: "Efectivo esperado",
                render: (s) => {
                  if (!canSeeExpected) return "—";
                  const expected = s.expectedCash ?? s.expected?.cash;
                  return expected == null ? "—" : formatMoney(expected);
                },
              },
              {
                label: "Contado",
                render: (s) =>
                  s.countedCash === null ? "—" : formatMoney(s.countedCash),
              },
              {
                label: "Diferencias por método",
                render: (s) =>
                  canSeeExpected &&
                  s.closedAt &&
                  [
                    s.differenceCash,
                    s.differenceCard,
                    s.differenceTransfer,
                  ].some((value) => value != null) ? (
                    <div>
                      <div>
                        Efectivo:{" "}
                        {s.differenceCash == null
                          ? "—"
                          : formatMoney(s.differenceCash)}
                      </div>
                      <div>
                        Tarjeta:{" "}
                        {s.differenceCard == null
                          ? "—"
                          : formatMoney(s.differenceCard)}
                      </div>
                      <div>
                        Transferencia:{" "}
                        {s.differenceTransfer == null
                          ? "—"
                          : formatMoney(s.differenceTransfer)}
                      </div>
                    </div>
                  ) : (
                    "—"
                  ),
              },
              {
                label: "Acciones",
                render: (s) => (
                  <>
                    {!s.closedAt && can(user.permissions, "sale:manage") && (
                      <Button variant="secondary" onClick={() => setClosing(s)}>
                        Cerrar y arquear
                      </Button>
                    )}
                    <SessionPrintButtons session={s} onPrint={setPrinting} />
                  </>
                ),
              },
            ]}
          />
        </QueryState>
      </section>
      {open && !suggestion.isLoading && (
        <FormModal
          title="Abrir mi caja"
          fields={[
            {
              ...requiredNumber(
                "openingAmount",
                "Efectivo inicial",
                suggestion.data?.amount ?? undefined,
              ),
              ...(suggestion.data?.fromSessionId
                ? { help: "Sugerido: lo que dejaste en tu último cierre." }
                : {}),
            },
            // Un fondo menor que lo dejado en el último cierre se explica con
            // una nota; no pide PIN (D-03).
            ...(suggestion.data?.fromSessionId
              ? [
                  {
                    key: "openingNote",
                    label: "Nota si el fondo es menor que el sugerido",
                    type: "textarea" as const,
                  },
                ]
              : []),
          ]}
          onClose={() => setOpen(false)}
          onSubmit={async ({ openingNote, ...data }) => {
            // La caja queda asignada a este equipo (el servidor usa su registro).
            await registerTerminal().catch(() => undefined);
            // Caja nueva, día nuevo: que este equipo use la última versión.
            window.dispatchEvent(new Event("nexora:check-update"));
            return post("/cash-sessions/open", {
              ...data,
              ...(String(openingNote ?? "").trim()
                ? { openingNote: String(openingNote).trim() }
                : {}),
              registerId: terminalIdentity().name,
            });
          }}
        />
      )}
      {movement && (
        <FormModal
          title="Movimiento de efectivo"
          fields={[
            {
              key: "type",
              label: "Tipo",
              type: "select",
              required: true,
              initial: "in",
              options: [
                { label: "Entrada de efectivo", value: "in" },
                { label: "Salida de efectivo", value: "out" },
              ],
            },
            { ...requiredNumber("amount", "Monto"), min: 0.01 },
            {
              key: "reason",
              label: "Motivo",
              required: true,
              type: "textarea",
            },
            // D-04: las salidas del turno sobre el límite de Ajustes
            // necesitan el PIN de un gerente (no el de la cajera).
            ...(can(user.permissions, "sale:manage")
              ? []
              : [
                  {
                    key: "managerPin",
                    label: "PIN del gerente",
                    type: "password" as const,
                    help: "Sólo para salidas que superen el límite del turno.",
                  },
                ]),
          ]}
          onClose={() => setMovement(false)}
          onSubmit={({ managerPin, ...data }) =>
            post("/cash-sessions/" + active.id + "/movements", {
              ...data,
              operationId: movement,
              ...(managerPin ? { managerPin } : {}),
            })
          }
        />
      )}
      {closing && (
        <CloseCashModal
          session={closing}
          onClose={() => setClosing(null)}
          onClosed={(cuadre) => {
            setPrintSession(closing.id);
            setClosing(null);
            setPrinting({ kind: "cuadre", data: cuadre });
            setAutoPrint(true);
          }}
        />
      )}
      {discarding && (
        <DiscardOfflineSale
          sale={discarding}
          needsPin={!manages}
          onClose={() => setDiscarding(null)}
          onDiscarded={async () => {
            setDiscarding(null);
            await client.invalidateQueries({ queryKey: ["pending-sales"] });
            toast("Venta sin conexión descartada. Quedó en la bitácora.");
          }}
        />
      )}
      <PrintModal
        printing={printing}
        onClose={() => {
          setPrinting(null);
          setPrintSession(undefined);
          setAutoPrint(false);
          window.dispatchEvent(new Event("nexora:check-update"));
        }}
        autoPrint={autoPrint}
        sessionId={printSession}
        onSwitch={setPrinting}
      />
    </div>
  );
}

// 05-A2: descartar una venta sin conexión en conflicto, con el PIN de un
// gerente si quien la pide es la cajera. La bitácora guarda quién aprobó, el
// motivo y lo que la caja tenía (artículos y pagos).
function DiscardOfflineSale({
  sale,
  needsPin,
  onClose,
  onDiscarded,
}: {
  sale: any;
  needsPin: boolean;
  onClose: () => void;
  onDiscarded: () => void;
}) {
  const [reason, setReason] = useState(""),
    [pin, setPin] = useState(""),
    [outcome, setOutcome] = useState<"returned" | "delivered">("returned"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lines: any[] = sale.receipt?.snapshot ?? [];
  const paid = (sale.input?.payments ?? []).reduce(
    (sum: number, p: any) => sum + Number(p.amount ?? 0),
    0,
  );
  return (
    <Modal open onClose={onClose} title="Descartar venta sin conexión">
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await discardWithApproval(
              sale,
              reason,
              needsPin ? pin : undefined,
              {
                post,
                deleteLocal: (id) => localDB.sales.delete(id),
              },
              outcome,
            );
            onDiscarded();
          } catch (e: any) {
            setError(businessErrorMessage(e));
            setBusy(false);
          }
        }}
      >
        <p>
          <strong>{sale.receipt?.number}</strong> ·{" "}
          {formatMoney(sale.receipt?.total ?? 0)}
          {sale.userName ? " · cobró " + sale.userName : ""}
        </p>
        {!!lines.length && (
          <ul className="discard-lines">
            {lines.map((line, index) => (
              <li key={index}>
                {line.qty} × {line.name}
              </li>
            ))}
          </ul>
        )}
        <label className="field">
          <span>¿Qué pasó con la mercancía?</span>
          <select
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as any)}
          >
            <option value="returned">
              No salió o se devolvió, con su dinero (no se mueve nada)
            </option>
            <option value="delivered">
              El cliente se la llevó y pagó (se registra la venta con su
              factura)
            </option>
          </select>
        </label>
        <p className="form-hint">
          {outcome === "delivered"
            ? "Se registra la venta real con los datos que guardó el servidor y los precios de hoy, en la caja de quien la cobró (" +
              formatMoney(paid) +
              " cobrados en el equipo). La revisa la cajera que la cobró, con el PIN de gerencia. Si el pago no cubre el total o falta algún dato, se rechaza: descártala como devuelta y vuelve a facturarla."
            : "La venta no se registra ni descuenta inventario. Lo cobrado en este equipo (" +
              formatMoney(paid) +
              ") queda anotado en la bitácora y en una alerta para gerencia: si el dinero quedó en la caja, el cuadre lo mostrará como sobrante."}
        </p>
        <label className="field">
          <span>Motivo obligatorio</span>
          <textarea
            required
            minLength={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {needsPin && (
          <label className="field">
            <span>PIN del gerente</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]{4,6}"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-footer">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" disabled={busy}>
            {busy ? "Descartando…" : "Descartar venta"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Customers() {
  const en = useLanguage() === "en";
  const ot = (text: string) => operacionesText(en, text);
  const user = useStore((state) => state.user)!;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["customers"],
    queryFn: () => api("/customers"),
  });
  const [create, setCreate] = useState(false),
    [search, setSearch] = useState(""),
    [editing, setEditing] = useState<any>(null),
    [anonymizing, setAnonymizing] = useState<any>(null);
  // SEC-05: sin gerencia, la API envía teléfono, correo y cédula/RNC
  // enmascarados («•••••••123») y sin gasto histórico. El correo enmascarado
  // no es un correo válido para el navegador; la API lo valida al guardar.
  const fullCustomer = seesCustomerPii(user.permissions);
  const fields: Field[] = [
    { key: "name", label: ot("Nombre"), required: true },
    { key: "phone", label: ot("Teléfono") },
    {
      key: "email",
      label: ot("Correo"),
      ...(fullCustomer ? { type: "email" } : {}),
    },
    { key: "legalId", label: ot("Cédula / RNC") },
    ...(can(useStore.getState().user!.permissions, "sale:manage")
      ? [requiredNumber("creditLimit", ot("Límite de crédito (RD$)"), 0)]
      : []),
    { key: "notes", label: ot("Notas"), type: "textarea" },
  ];
  const rows = (query.data || []).filter((c: any) =>
    // P5: sin acceso completo la búsqueda no usa el teléfono, para
    // no servir de oráculo de los dígitos ocultos.
    (c.name + " " + (fullCustomer ? c.phone : ""))
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <div className="catalog-screen">
      <Heading
        title={ot("Clientes")}
        caption={ot("Consulta contactos, compras y datos de crédito desde un solo directorio.")}
      >
        <Button onClick={() => setCreate(true)}>
          <Plus size={17} />
          {ot("Nuevo cliente")}
        </Button>
      </Heading>
      <section
        className="panel catalog-panel"
        aria-labelledby="customers-list-title"
      >
        <div className="panel-heading catalog-panel-heading">
          <div>
            <h2 id="customers-list-title">{ot("Directorio de clientes")}</h2>
            <p>{ot("Busca por nombre o teléfono y revisa su historial comercial.")}</p>
          </div>
          <Badge tone="violet">{rows.length} {ot("clientes")}</Badge>
        </div>
        <div className="table-toolbar catalog-toolbar">
          <Filter
            value={search}
            onChange={setSearch}
            placeholder={ot("Buscar nombre o teléfono")}
          />
        </div>
        <QueryState english={en} query={query}>
          <DataTable english={en}
            cards
            rows={(query.data || []).filter((c: any) =>
              // P5: sin acceso completo la búsqueda no usa el teléfono, para
              // no servir de oráculo de los dígitos ocultos.
              (c.name + " " + (fullCustomer ? c.phone : ""))
                .toLowerCase()
                .includes(search.toLowerCase()),
            )}
            empty={ot("No encontramos clientes")}
            emptyDescription={ot("Revisa la búsqueda o registra una persona con Nuevo cliente.")}
            columns={[
              { label: ot("Cliente"), render: (c) => <strong>{c.name}</strong> },
              {
                label: ot("Contacto"),
                render: (c) => (
                  <span>
                    {customerPrivateDisplay(c.phone, fullCustomer)}
                    <small>{c.email}</small>
                  </span>
                ),
              },
              {
                label: ot("Cédula / RNC"),
                // P5 + SEC-05: la API ya envía el dato enmascarado a la caja;
                // la vista lo acorta igual («•••123») con el mismo criterio
                // de acceso que la API (fullCustomer).
                render: (c) => customerPrivateDisplay(c.legalId, fullCustomer),
              },
              ...(fullCustomer
                ? [
                    { label: ot("Compras"), render: (c: any) => c.purchases },
                    {
                      label: ot("Total gastado"),
                      className: "operations-money",
                      render: (c: any) => formatMoney(c.totalSpent),
                    },
                    {
                      label: ot("Última compra"),
                      render: (c: any) =>
                        c.lastPurchase
                          ? dateLabel(c.lastPurchase, en ? "en-US" : "es-DO")
                          : ot("Aún sin compras"),
                    },
                  ]
                : []),
              {
                label: ot("Acción"),
                render: (c) => (
                  <div className="table-actions">
                    <button className="text-link" onClick={() => setEditing(c)}>
                      {ot("Editar")}
                    </button>
                    {can(user.permissions, "customers:erase") && (
                      <button
                        className="text-link danger-text"
                        onClick={() => setAnonymizing(c)}
                      >
                        {ot("Anonimizar")}
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </QueryState>
      </section>
      {create && (
        <FormModal english={en}
          title={ot("Nuevo cliente")}
          fields={fields}
          notice={<CustomerPrivacyNotice />}
          onClose={() => setCreate(false)}
          onSubmit={(data) => post("/customers", data)}
        />
      )}
      {editing && (
        <FormModal english={en}
          title={ot("Editar cliente")}
          fields={fields}
          notice={<CustomerPrivacyNotice />}
          // P5: «Editar» tampoco muestra teléfono ni cédula/RNC completos.
          initial={{
            ...editing,
            phone: customerEditValue(editing.phone, fullCustomer),
            legalId: customerEditValue(editing.legalId, fullCustomer),
          }}
          onClose={() => setEditing(null)}
          onSubmit={(data) => mutate("/customers/" + editing.id, data, "PATCH")}
        />
      )}
      {anonymizing && (
        <ConfirmModal english={en}
          title={ot("Anonimizar cliente")}
          description={
            (anonymizing.debt > 0
              ? `${anonymizing.name}${ot(" todavía debe ")}${formatMoney(anonymizing.debt)}${ot(" (crédito o contraentrega): no se puede anonimizar hasta que salde la deuda. ")}`
              : "") + customerAnonymizationText(en, anonymizing.name)
          }
          confirmLabel={ot("Anonimizar")}
          onClose={() => setAnonymizing(null)}
          onConfirm={async (reason) => {
            await post(`/customers/${anonymizing.id}/anonymize`, {
              reason,
              requestRef: `APP-${new Date().toISOString()}`,
            });
            await client.invalidateQueries({ queryKey: ["customers"] });
            toast(ot("Cliente anonimizado."));
          }}
        />
      )}
    </div>
  );
}

export function Promotions() {
  const ot = useOperationsText();
  const en = useLanguage() === "en";
  const query = useQuery({
    queryKey: ["clearance"],
    queryFn: () => api("/promotions/clearance-candidates"),
  });
  const promos = useQuery({
    queryKey: ["promotions"],
    queryFn: () => api("/promotions"),
  });
  const cats = useQuery({
    queryKey: ["categories"],
    queryFn: () => api("/categories"),
  });
  const client = useQueryClient();
  const [tab, setTab] = useState("clearance"),
    [offer, setOffer] = useState<any>(null),
    [create, setCreate] = useState(false);
  return (
    <PremiumWorkspace area="promotions">
      <Heading
        eyebrow={en ? "YOUR BUSINESS, WITH CLARITY" : "TU NEGOCIO, CON CLARIDAD"}
        title={ot("Dale una nueva oportunidad")}
        caption={ot("Libera espacio, recupera capital y sorprende a tus clientes.")}
      >
        <Button onClick={() => setCreate(true)}>
          <Plus size={17} />
          {ot("Nueva promoción")}</Button>
      </Heading>
      <div className="clearance-intro">
        <div className="clearance-symbol">
          <Sparkles size={27} />
        </div>
        <div>
          <h2>{ot("El momento perfecto para una oferta")}</h2>
          <p>
            Prioriza productos sin rotación o próximos a vencer. El descuento
            sugerido conserva al menos 15% de margen según el costo actual.
          </p>
        </div>
        <Badge tone="pink">{query.data?.length || 0} {ot("oportunidades")}</Badge>
      </div>
      <div className="tabs outside">
        <button
          className={tab === "clearance" ? "active" : ""}
          onClick={() => setTab("clearance")}
        >
          {ot("Candidatos a liquidación")}</button>
        <button
          className={tab === "promos" ? "active" : ""}
          onClick={() => setTab("promos")}
        >
          {ot("Mis promociones")}</button>
      </div>
      {tab === "clearance" ? (
        <QueryState english={en} query={query}>
          <div className="clearance-grid">
            {query.data?.map((c: any) => (
              <article className="panel clearance-card" key={c.variantId}>
                <div className="clearance-top">
                  <img src={c.imageUrl || "/products/accessories.svg"} alt={c.name} loading="lazy" decoding="async" onError={(event) => handleCatalogImageError(event.currentTarget)} />
                  <div>
                    <Badge
                      tone={
                        c.daysToExpiry !== null && c.daysToExpiry < 30
                          ? "warning"
                          : "violet"
                      }
                    >
                      {c.daysToExpiry !== null
                        ? (en ? `${c.daysToExpiry} days to expiry` : `${c.daysToExpiry} días para vencer`)
                        : (en ? `${c.daysIdle} days without sales` : `${c.daysIdle} días sin venta`)}
                    </Badge>
                    <h3>{c.name}</h3>
                    <small>
                      {c.sku} · {c.category}
                    </small>
                    {c.daysToExpiry !== null && (
                      <small>
                        La oferta se aplica a la variante; la caja vende los
                        lotes más antiguos primero.
                      </small>
                    )}
                  </div>
                </div>
                <div className="clearance-metrics">
                  <div>
                    <span>Stock</span>
                    <strong>{c.stock} {ot("unidades")}</strong>
                  </div>
                  <div>
                    <span>{ot("Capital inmovilizado")}</span>
                    <strong>{formatMoney(c.capital)}</strong>
                  </div>
                  <div>
                    <span>{ot("Margen actual")}</span>
                    <strong>{c.margin}%</strong>
                  </div>
                  <div>
                    <span>{ot("Descuento sugerido")}</span>
                    <strong className="violet-text">
                      {c.suggestedDiscount}%
                    </strong>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  className="full-width"
                  disabled={c.suggestedDiscount <= 0}
                  onClick={() => setOffer(c)}
                >
                  <Sparkles size={16} />
                  {c.suggestedDiscount <= 0
                    ? "Sin margen para oferta"
                    : "Crear oferta"}{" "}
                  <ArrowRight size={16} />
                </Button>
              </article>
            ))}
          </div>
          {!query.data?.length && (
            <Empty
              title={ot("Tu inventario está en movimiento")}
              description={ot("No hay candidatos según tus umbrales actuales.")}
            />
          )}
        </QueryState>
      ) : (
        <div className="panel">
          <QueryState english={en} query={promos}>
            <DataTable english={en}
              rows={promos.data || []}
              columns={[
                {
                  label: ot("Promoción"),
                  render: (p) => <strong>{p.name}</strong>,
                },
                { label: ot("Tipo"), render: (p) => p.type },
                {
                  label: ot("Valor"),
                  render: (p) => p.value + (p.type === "percent" ? "%" : ""),
                },
                {
                  label: ot("Vigencia"),
                  render: (p) =>
                    dateLabel(p.startsAt, en ? "en-US" : "es-DO") + " – " + dateLabel(p.endsAt, en ? "en-US" : "es-DO"),
                },
                {
                  label: ot("Estado"),
                  render: (p) => (
                    <Badge tone={p.active ? "success" : "neutral"}>
                      {p.active ? "Activa" : "Inactiva"}
                    </Badge>
                  ),
                },
                {
                  label: ot("Acción"),
                  render: (p) => (
                    <button
                      className="text-link"
                      onClick={async () => {
                        try {
                          await mutate(
                            "/promotions/" + p.id,
                            { active: !p.active },
                            "PATCH",
                          );
                          await client.invalidateQueries();
                        } catch (e: any) {
                          toast(e.message, true);
                        }
                      }}
                    >
                      {p.active ? ot("Desactivar") : ot("Activar")}
                    </button>
                  ),
                },
              ]}
            />
          </QueryState>
        </div>
      )}
      {offer && (
        <FormModal english={en}
          title={"Crear oferta · " + offer.name}
          fields={[
            {
              key: "name",
              label: ot("Nombre de la oferta"),
              initial: "Oferta · " + offer.name,
              required: true,
            },
            {
              ...requiredNumber(
                "value",
                "Descuento (%)",
                offer.suggestedDiscount,
              ),
              max: offer.suggestedDiscount,
              help: `Máximo ${offer.suggestedDiscount}% para conservar al menos 15% de margen según costo y precio actuales.`,
            },
            {
              key: "endsAt",
              label: ot("Fecha de finalización"),
              type: "date",
              initial: new Date(
                Date.now() +
                  Math.max(0, Math.min(14, offer.daysToExpiry ?? 14)) *
                    86400000,
              )
                .toISOString()
                .slice(0, 10),
              required: true,
            },
          ]}
          onClose={() => setOffer(null)}
          onSubmit={(data) =>
            post("/promotions", {
              ...data,
              type: "percent",
              startsAt: new Date().toISOString(),
              endsAt: new Date(data.endsAt + "T23:59:59-04:00").toISOString(),
              scope: { variantId: offer.variantId },
              isClearance: true,
            })
          }
        />
      )}
      {create && (
        <FormModal english={en}
          title={ot("Nueva promoción")}
          fields={[
            { key: "name", label: ot("Nombre"), required: true },
            {
              key: "type",
              label: ot("Tipo"),
              type: "select",
              initial: "percent",
              required: true,
              options: [
                { label: ot("Descuento porcentual"), value: "percent" },
                { label: ot("Descuento fijo por unidad"), value: "amount" },
                { label: ot("Precio especial"), value: "special_price" },
                { label: "2 × 1", value: "nxm" },
                { label: ot("Segundo a mitad de precio"), value: "second_half" },
              ],
            },
            requiredNumber("value", "Porcentaje, descuento o precio", 15),
            {
              key: "categoryId",
              label: ot("Categoría"),
              type: "select",
              required: true,
              options: cats.data?.map((c: any) => ({
                label: c.name,
                value: c.id,
              })),
            },
            {
              key: "startsAt",
              label: ot("Inicio"),
              type: "date",
              initial: today(),
              required: true,
            },
            { key: "endsAt", label: ot("Fin"), type: "date", required: true },
          ]}
          onClose={() => setCreate(false)}
          onSubmit={(data) => {
            const { categoryId, ...values } = data;
            return post("/promotions", {
              ...values,
              startsAt: new Date(
                data.startsAt + "T00:00:00-04:00",
              ).toISOString(),
              endsAt: new Date(data.endsAt + "T23:59:59-04:00").toISOString(),
              scope: {
                categoryId,
                ...(data.type === "nxm" ? { buy: 2, pay: 1 } : {}),
              },
            });
          }}
        />
      )}
    </PremiumWorkspace>
  );
}

const reportList = [
  ["sales", "Ventas detalladas"],
  ["fiscal", "Libro fiscal NCF (emitidos y anulados)"],
  ["monthly-consumption", "Consumo mensual"],
  ["profit", "Utilidad por producto"],
  ["inventory-value", "Inventario valorizado"],
  ["kardex", "Kardex"],
  ["low-stock", "Stock bajo y reposición"],
  ["no-movement", "Productos sin movimiento"],
  ["expiring", "Lotes próximos a vencer"],
  ["abc", "Clasificación ABC"],
  ["expenses", "Gastos y presupuesto"],
  ["income-statement", "Estado de resultados"],
  ["cash", "Cierres y diferencias"],
  ["by-seller", "Ventas por vendedor"],
  ["by-payment", "Ventas por método de pago"],
  [
    "ventas-categoria-forma-pago",
    "Ventas por categoría y forma de pago (% y monto)",
  ],
  ["income-by-day", "Ingresos por día y método"],
  ["formal", "Informe formal diario/mensual"],
  ["returns-discounts", "Devoluciones y descuentos"],
  ["customers", "Mejores clientes"],
  ["purchases", "Compras y cuentas por pagar"],
];
// Dueña (21-oct): los reportes ordenados por grupos plegables; en el móvil,
// lista vertical (nada de fila horizontal).
const REPORT_GROUPS: [string, string[]][] = [
  [
    "Ventas",
    [
      "sales",
      "fiscal",
      "monthly-consumption",
      "ventas-categoria-forma-pago",
      "returns-discounts",
      "anulaciones",
      "devoluciones-producto",
      "por-mayor-detalle",
    ],
  ],
  [
    "Caja y pagos",
    [
      "cash",
      "descuadres",
      "diferencias-cuadre",
      "by-payment",
      "income-by-day",
      "entradas-cuenta",
      "formas-pago-mes",
      "formas-pago-categoria",
    ],
  ],
  [
    "Contraentregas y crédito",
    [
      "creditos-por-antiguedad",
      "clientes-con-mas-deuda",
      "cobros-por-mes",
      "envios-mensajero",
    ],
  ],
  [
    "Clientes",
    [
      "customers",
      "top-clientes",
      "clientes-nuevos-por-mes",
      "frecuencia-de-compra",
      "clientes-inactivos",
    ],
  ],
  [
    "Inventario",
    [
      "inventory-value",
      "kardex",
      "low-stock",
      "no-movement",
      "expiring",
      "abc",
      "purchases",
    ],
  ],
  [
    "Vendedoras",
    ["by-seller", "ranking-cajeras", "descuentos-cajera", "margen-por-cajera"],
  ],
  ["Margen y resultados", ["profit", "expenses", "income-statement", "formal"]],
];
// Lo que el servidor agrega después cae en su grupo por nombre.
const SERVER_GROUP: Record<string, string> = {
  Ventas: "Ventas",
  Dinero: "Caja y pagos",
  "Clientes y crédito": "Clientes",
  Inventario: "Inventario",
  Margen: "Margen y resultados",
};
export function groupReports(
  reports: { id: string; name: string; group?: string }[],
) {
  const out = new Map<string, { id: string; name: string }[]>(
    REPORT_GROUPS.map(([g]) => [g, []]),
  );
  for (const r of reports) {
    const fixed = REPORT_GROUPS.find(([, ids]) => ids.includes(r.id))?.[0];
    const group = fixed ?? SERVER_GROUP[r.group ?? ""] ?? "Ventas";
    out.get(group)!.push({ id: r.id, name: r.name });
  }
  return [...out].filter(([, list]) => list.length);
}
function ReportGuide({ name }: { name: string }) {
  const en = useLanguage() === "en";
  const [open, setOpen] = useState(false);
  const guide = useQuery({
    queryKey: ["reporte-guia", name],
    queryFn: () =>
      api<{ queEs: string; paraQueSirve: string; comoSeLee: string }>(
        `/reportes/${encodeURIComponent(name)}/guia`,
      ),
    enabled: open,
  });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{en ? "About this report and how to read it" : "¿Qué es y cómo se lee?"}</summary>
      {guide.isError && <p>{en ? "Unable to load the explanation." : "No pudimos cargar la explicación."}</p>}
      {guide.data && (
        <>
          {en && <p className="muted">This explanation is provided by the server in Spanish.</p>}
          <p>{guide.data.queEs}</p>
          <p>{guide.data.paraQueSirve}</p>
          <p>{guide.data.comoSeLee}</p>
        </>
      )}
    </details>
  );
}
export function Reports() {
  const en = useLanguage() === "en";
  const user = useStore((s) => s.user);
  // Los 40 reportes de la dueña (orden 18-oct) vienen del servidor, ya
  // filtrados por permiso (los de margen solo con profit:read).
  const extra = useQuery({
    queryKey: ["reportes-40"],
    queryFn: () =>
      api<
        { name: string; title: string; group: string; exportable?: boolean }[]
      >("/reportes"),
  });
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const allReports: string[][] = [
    ...reportList,
    ...(extra.data ?? []).map((r) => [r.name, r.title]),
  ];
  const serverGroup = new Map(
    (extra.data ?? []).map((r) => [r.name, r.group] as const),
  );
  const [openGroup, setOpenGroup] = useState<string | null>("Ventas");
  const [report, setReport] = useState("sales"),
    [from, setFrom] = useState(today().slice(0, 8) + "01"),
    [to, setTo] = useState(today()),
    // Los listados largos (ventas, kardex, devoluciones) llegan por páginas
    // con su total; Excel y PDF traen el período completo.
    [page, setPage] = useState(1);
  const inverted = !!from && !!to && from > to;
  const query = useQuery({
    queryKey: ["report", report, from, to, page],
    queryFn: () => api(`/reports/${report}?from=${from}&to=${to}&page=${page}`),
    // Rango invertido: se avisa aquí, sin pedirlo (no es falta de conexión).
    enabled: report !== "income-by-day" && report !== "formal" && !inverted,
  });
  const rows = query.data?.rows || [];
  const displayRows = reportDisplayRows(report, rows);
  const total: number = query.data?.total ?? rows.length;
  const limit: number = query.data?.limit ?? (rows.length || 1);
  const pages = Math.max(1, Math.ceil(total / limit));
  const columns = Object.keys(displayRows[0] || {})
    .filter((k) => k !== "class")
    .map((key) => {
      const money = isReportMoneyColumn(key);
      return {
        label: key.replace(/_/g, " "),
        render: (row: any) => (
          <span
            className={money ? "report-number report-money" : undefined}
          >
            {formatReportCell(key, row[key])}
          </span>
        ),
      };
    });
  return (
    <PremiumWorkspace area="reports">
      <div className="report-premium-heading">
      <ReportEmblem />
      <Heading
        eyebrow={en ? "YOUR BUSINESS, WITH CLARITY" : "TU NEGOCIO, CON CLARIDAD"}
        title={en ? "Reports" : "Reportes"}
        caption={en ? "Explore your store records and make informed decisions." : "Transforma tus datos en decisiones para el pr\u00f3ximo paso."}
      />
      </div>
      <div className="reports-layout">
        <aside className="panel report-menu">
          <h2 className="report-explorer-title">{en ? "Report explorer" : "Explorador de reportes"}</h2>
          {groupReports(
            allReports
              .filter(
                ([id]) =>
                  id !== "formal" ||
                  can(user?.permissions ?? [], "profit:read"),
              )
              .map(([id, name]) => ({ id, name, group: serverGroup.get(id) })),
          ).map(([group, list]) => {
            const open =
              openGroup === group || list.some((r) => r.id === report);
            return (
              <div key={group} className="report-group">
                <button
                  type="button"
                  className="report-group-title"
                  aria-expanded={open}
                  onClick={() => setOpenGroup(open ? null : group)}
                >
                  {reportLabel(group, en)}
                  <span className="report-group-count">{list.length}</span>
                  <ChevronRight
                    size={14}
                    className={open ? "report-group-open" : ""}
                  />
                </button>
                {open &&
                  list.map(({ id, name }) => (
                    <button
                      key={id}
                      onClick={() =>
                        withTransition(() => {
                          setReport(id);
                          setOpenGroup(group);
                          setPage(1);
                        })
                      }
                      className={report === id ? "active" : ""}
                      aria-current={report === id ? "page" : undefined}
                    >
                      <FileText size={17} />
                      {reportLabel(name, en)}
                      <ChevronRight size={14} />
                    </button>
                  ))}
              </div>
            );
          })}
        </aside>
        {report === "formal" ? (
          <FormalReports />
        ) : report === "income-by-day" ? (
          <IncomeByDay />
        ) : (
          <section className="panel report-workspace">
            <div className="panel-heading report-workspace-heading">
              <div>
                <h2>{reportLabel(allReports.find((r) => r[0] === report)?.[1] ?? "", en)}</h2>
                <p>{en ? "Records from your store." : "Informaci\u00f3n registrada en tu tienda."}</p>
              </div>
              <div className="table-actions">
                {can(user?.permissions ?? [], "reports:read") &&
                  (["xlsx", "pdf"] as const).map((format) => (
                    <Button
                      variant="secondary"
                      key={format}
                      disabled={busy !== null}
                      onClick={async () => {
                        if (inverted) return toast(en ? "Fix the dates first." : "Corrige las fechas primero.", true);
                        const nuevo = extra.data?.find(
                          (r) => r.name === report,
                        )?.exportable;
                        setBusy(format);
                        try {
                          await download(
                            nuevo
                              ? exportPath(report, from, to, format)
                              : `/reports/${report}?from=${from}&to=${to}&format=${format}`,
                            nuevo
                              ? exportFileName(report, format)
                              : `${report}.${format}`,
                          );
                        } catch (error: any) {
                          // 400 trae el motivo (p. ej. límite de 20,000 filas).
                          toast(
                            error.message !== DOWNLOAD_FAILED
                              ? error.message
                              : (en ? "Unable to download the report. Check your dates and connection, then try again." : "No pudimos descargar el reporte. Revisa las fechas y tu conexión e inténtalo de nuevo."),
                            true,
                          );
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      <Download size={16} />
                      {busy === format
                        ? (en ? "Preparing\u2026" : "Preparando\u2026")
                        : format === "xlsx"
                          ? (en ? "Download Excel" : "Descargar Excel")
                          : (en ? "Download PDF" : "Descargar PDF")}
                    </Button>
                  ))}
              </div>
            </div>
            {extra.data?.find((r) => r.name === report)?.exportable && (
              <ReportGuide name={report} />
            )}
            <div className="date-filters">
              <label className="field">
                <span>{en ? "From" : "Desde"}</span>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setPage(1);
                  }}
                  required
                />
              </label>
              <label className="field">
                <span>{en ? "To" : "Hasta"}</span>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setPage(1);
                  }}
                  required
                />
              </label>
              {inverted ? (
                <Badge tone="danger">Corrige las fechas</Badge>
              ) : (
                <Badge tone="violet">{total} registros</Badge>
              )}
            </div>
            {report.startsWith("ventas-mes-") && (
              <p className="muted">
                {en ? "Compares the month of the To date; the From date does not change the result." : "Compara el mes de la fecha «Hasta»; la fecha «Desde» no cambia el resultado."}
              </p>
            )}
            {pages > 1 && (
              <div className="pagination">
                <span>
                  {en ? "Showing" : "Mostrando"} {(page - 1) * limit + 1}–
                  {(page - 1) * limit + rows.length} {en ? "of" : "de"} {total}. {en ? "Exports include the whole period, subject to the report’s row limit." : "Las exportaciones incluyen todo el período, sujeto al límite de filas del reporte."}
                </span>
                <Button
                  variant="ghost"
                  disabled={page === 1 || query.isFetching}
                  onClick={() => setPage(page - 1)}
                >
                  {en ? "Previous" : "Anteriores"}
                </Button>
                <Button
                  variant="ghost"
                  disabled={page >= pages || query.isFetching}
                  onClick={() => setPage(page + 1)}
                >
                  {en ? "Next" : "Siguientes"}
                </Button>
              </div>
            )}
            {inverted ? (
              <p className="form-error" role="alert">
                La fecha inicial es posterior a la final.
              </p>
            ) : (
              <QueryState query={query}>
                <DataTable
                  rows={displayRows}
                  columns={columns}
                  empty="No hay datos para este período"
                  emptyIllustration="reportes"
                  emptyDescription="Prueba otras fechas o registra una venta para consultar este reporte."
                />
              </QueryState>
            )}
          </section>
        )}
      </div>
    </PremiumWorkspace>
  );
}

export function Alerts({ go }: { go?: (page: string) => void }) {
  const en = useLanguage() === "en";
  const [status, setStatus] = useState("new");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["alerts", status],
    queryFn: () => api("/alerts?status=" + status),
  });
  const client = useQueryClient();
  const rows = (query.data || []).filter(
    (a: any) => status === "all" || a.status === status,
  );
  const selected = rows.find((a: any) => a.id === selectedId);
  // Interfaz optimista (solo alertas, nunca dinero): la alerta cambia al
  // instante y, si el servidor falla, vuelve como estaba y se avisa.
  const setAlertStatus = async (id: string, next: "seen" | "resolved") => {
    const key = ["alerts", status];
    await client.cancelQueries({ queryKey: key });
    const previous = client.getQueryData(key);
    client.setQueryData(key, (old: any) =>
      Array.isArray(old)
        ? old.map((row: any) => (row.id === id ? { ...row, status: next } : row))
        : old,
    );
    try {
      await mutate("/alerts/" + id, { status: next }, "PATCH");
    } catch (error: any) {
      client.setQueryData(key, previous);
      toast(error?.message || (en ? "Could not update the alert." : "No se pudo actualizar la alerta."), true);
      return;
    }
    await client.invalidateQueries();
  };
  return (
    <PremiumWorkspace area="alerts">
      <Heading
        eyebrow={en ? "YOUR BUSINESS, WITH CLARITY" : "TU NEGOCIO, CON CLARIDAD"}
        title={en ? "What matters, on time" : "Lo importante, a tiempo"}
        caption={en ? "An attention center to keep your store one step ahead." : "Un centro de atención para mantener tu tienda un paso adelante."}
      >
        <Button variant="secondary" onClick={() => query.refetch()}>
          <RefreshCw size={17} />
          {en ? "Refresh" : "Actualizar"}
        </Button>
      </Heading>
      <div className="panel">
        <div className="table-toolbar">
          <div className="tabs">
            {[
              ["new", en ? "New" : "Nuevas"],
              ["seen", en ? "Seen" : "Vistas"],
              ["resolved", en ? "Resolved" : "Resueltas"],
              ["all", en ? "All" : "Todas"],
            ].map(([id, label]) => (
              <button
                className={status === id ? "active" : ""}
                key={id}
                onClick={() => setStatus(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <Badge tone="warning">{rows.length} {en ? (rows.length === 1 ? "alert" : "alerts") : (rows.length === 1 ? "alerta" : "alertas")}</Badge>
        </div>
        <QueryState english={en} query={query}>
          <div className="alerts-workspace-layout">
          <div className="alerts-list">
            {rows.map((a: any) => (
              <div className="alert-row" key={a.id}>
                <div
                  className={`alert-symbol ${a.severity === "high" ? "orange" : "violet"}`}
                >
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <button className="alert-detail-trigger" aria-expanded={selectedId === a.id} onClick={() => setSelectedId(selectedId === a.id ? null : a.id)}><strong>{a.message}</strong></button>
                  <p>
                    {dateLabel(a.createdAt, en ? "en-US" : "es-DO")} · {alertTypeLabel(a.type)}
                  </p>
                </div>
                <Badge tone={a.severity === "high" ? "danger" : "warning"}>
                  {a.severity === "high" ? (en ? "High" : "Prioritaria") : (en ? "Attention" : "Atención")}
                </Badge>
                <div className="table-actions">
                  {a.type === "sale_void_request" && go && (
                    <button
                      className="text-link"
                      onClick={() => go("void-requests")}
                    >
                      {en ? "Review request" : "Revisar solicitud"}
                    </button>
                  )}
                  {a.type !== "sale_void_request" &&
                    a.status !== "seen" &&
                    a.status !== "resolved" && (
                      <button
                        className="text-link"
                        onClick={() => void setAlertStatus(a.id, "seen")}
                      >
                        {en ? "Mark as seen" : "Marcar vista"}
                      </button>
                    )}
                  {a.type !== "sale_void_request" &&
                    a.status !== "resolved" && (
                      <button
                        className="text-link"
                        onClick={() => void setAlertStatus(a.id, "resolved")}
                      >
                        {en ? "Resolve" : "Resolver"}
                      </button>
                    )}
                </div>
              </div>
            ))}
            {!rows.length && (
              <Empty
                title={en ? "Everything is in order" : "Todo en orden por aquí"}
                description={en ? "Alerts will appear when your store needs attention." : "Las alertas aparecerán cuando tu tienda necesite atención."}
              />
            )}
          </div>
          <aside className="alert-detail panel" aria-live="polite">
            {selected ? <>
              <h2>{selected.message}</h2>
              <dl><dt>{en ? "Date" : "Fecha"}</dt><dd>{dateLabel(selected.createdAt, en ? "en-US" : "es-DO")}</dd>
              <dt>{en ? "Category" : "Categoría"}</dt><dd>{alertTypeLabel(selected.type)}</dd>
              <dt>{en ? "Priority" : "Prioridad"}</dt><dd>{selected.severity === "high" ? (en ? "High" : "Prioritaria") : (en ? "Attention" : "Atención")}</dd></dl>
              <Button variant="secondary" onClick={() => setSelectedId(null)}>{en ? "Close details" : "Cerrar detalle"}</Button>
            </> : <><h2>{en ? "Alert details" : "Detalle de alerta"}</h2><p>{en ? "Select an alert to review its information. Actions remain next to each record." : "Selecciona una alerta para revisar su información. Las acciones permanecen junto a cada registro."}</p></>}
          </aside>
          </div>
        </QueryState>
      </div>
    </PremiumWorkspace>
  );
}

// B-01: con la bandera de caja ciega la API manda los importes en null.
const HIDDEN_AMOUNT = "—";
const saleMoney = (s: any, value: unknown) =>
  s.hiddenUntilClose ? HIDDEN_AMOUNT : formatMoney(value as any);

export function SalesHistory() {
  const en = useLanguage() === "en";
  const [previewId, setPreviewId] = useState<string | null>(null);
  const user = useStore((s) => s.user)!;
  const [selected, setSelected] = useState<any>(null),
    [voiding, setVoiding] = useState<any>(null),
    [requestingVoid, setRequestingVoid] = useState<any>(null),
    [returning, setReturning] = useState<any>(null),
    [installment, setInstallment] = useState<any>(null),
    [rejecting, setRejecting] = useState<any>(null),
    [correctingTransfer, setCorrectingTransfer] = useState<any>(null),
    [unverifying, setUnverifying] = useState<any>(null),
    [moving, setMoving] = useState<any>(null),
    [replacingPayments, setReplacingPayments] = useState<any>(null),
    [search, setSearch] = useState(""),
    [saleDate, setSaleDate] = useState("");
  // Cajas para elegir destino al mover un cobro: solo se pide con el diálogo abierto.
  const cashSessionsForMove = useQuery<any[]>({
    queryKey: ["cash-sessions-move"],
    queryFn: () => api("/cash-sessions"),
    enabled: !!moving,
  });
  const params = new URLSearchParams();
  if (search.trim()) params.set("q", search.trim());
  if (saleDate) params.set("date", saleDate);
  const query = useQuery({
    queryKey: ["sales", search.trim(), saleDate],
    queryFn: () => api("/sales" + (params.size ? "?" + params : "")),
  });
  const sessions = useQuery({
    queryKey: ["cash-sessions"],
    queryFn: () => api("/cash-sessions"),
  });
  const client = useQueryClient();
  const session = sessions.data?.find(
    (s: any) => !s.closedAt && s.userId === user.id,
  );
  const preview = query.data?.find((sale: any) => sale.id === previewId);
  return (
    <section className="sales-fusion">
      <Heading
        eyebrow={
          en ? "YOUR BUSINESS, WITH CLARITY" : "TU NEGOCIO, CON CLARIDAD"
        }
        title={
          en ? "Every sale tells a story" : "Cada venta tiene una historia"
        }
        caption={
          en
            ? "Search, filter and review every sale in detail."
            : "Consulta, filtra y revisa el detalle de tus ventas."
        }
      />
      {!query.isPending && !query.isError && (
        <SalesFusionStats rows={query.data || []} />
      )}
      <div className="sales-fusion-layout">
        <div className="panel sales-fusion-list">
          <div className="table-toolbar">
            <Filter
              value={search}
              onChange={setSearch}
              placeholder={en ? "Search sale number" : "Buscar número de venta"}
            />
            <label className="table-search">
              <span>{en ? "Date" : "Fecha"}</span>
              <input
                type="date"
                value={saleDate}
                onChange={(event) => setSaleDate(event.target.value)}
                aria-label={
                  en ? "Search sales by date" : "Buscar ventas de una fecha"
                }
              />
            </label>
          </div>
          <QueryState query={query}>
            <DataTable
              rows={query.data || []}
              columns={[
                {
                  label: en ? "Sale no." : "Venta n.º",
                  render: (s) => (
                    <button
                      type="button"
                      className="sales-fusion-number"
                      aria-pressed={previewId === s.id}
                      onClick={() => setPreviewId(s.id)}
                    >
                      {s.number}
                    </button>
                  ),
                },
                {
                  label: en ? "Customer" : "Cliente",
                  render: (s) => s.customerName ?? "—",
                },
                {
                  label: en ? "Date" : "Fecha",
                  render: (s) =>
                    new Date(s.createdAt).toLocaleDateString(
                      en ? "en-US" : "es-DO",
                      {
                        timeZone: "America/Santo_Domingo",
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      },
                    ),
                },
                {
                  label: en ? "Status" : "Estado",
                  render: (s) => (
                    <>
                      <Badge
                        tone={s.status === "voided" ? "danger" : "success"}
                      >
                        {s.status === "voided"
                          ? en
                            ? "Voided"
                            : "Anulada"
                          : en
                            ? "Completed"
                            : "Completada"}
                      </Badge>
                      {s.voidRequest && (
                        <small>
                          {" "}
                          · {en ? "Request" : "Solicitud"}{" "}
                          {
                            (
                              {
                                pending: en ? "pending" : "pendiente",
                                approved: en ? "approved" : "aprobada",
                                rejected: en ? "rejected" : "rechazada",
                                cancelled: en ? "cancelled" : "cancelada",
                              } as Record<string, string>
                            )[s.voidRequest.status]
                          }
                        </small>
                      )}
                    </>
                  ),
                },
                { label: "Total", render: (s) => saleMoney(s, s.total) },
                {
                  label: en ? "Outstanding balance" : "Saldo pendiente",
                  render: (s) => saleMoney(s, s.creditBalance ?? 0),
                },
                {
                  label: en ? "Payments" : "Pagos",
                  render: (s) =>
                    s.hiddenUntilClose
                      ? en
                        ? "Visible after closing your register"
                        : "Se ve al cerrar tu caja"
                      : s.payments
                          .map((p: any) =>
                            en
                              ? ((
                                  {
                                    cash: "Cash",
                                    card: "Card",
                                    transfer: "Transfer",
                                  } as Record<string, string>
                                )[p.method] ?? p.method)
                              : paymentOptions.find((o) => o.value === p.method)
                                  ?.label,
                          )
                          .join(" + "),
                },
                {
                  label: en ? "Actions" : "Acciones",
                  render: (s) => (
                    <div className="table-actions">
                      <button
                        onClick={() => setSelected(s)}
                        aria-label={(en ? "View " : "Ver ") + s.number}
                      >
                        <Eye size={18} />
                      </button>
                      <button
                        onClick={() =>
                          download(
                            "/sales/" + s.id + "/receipt.pdf",
                            s.number + ".pdf",
                          ).catch((e) => toast(e.message, true))
                        }
                        aria-label={(en ? "PDF for " : "PDF de ") + s.number}
                      >
                        <Download size={18} />
                      </button>
                      <button
                        onClick={() =>
                          printPdf("/sales/" + s.id + "/receipt.pdf").catch(
                            (e) => toast(e.message, true),
                          )
                        }
                        aria-label={
                          (en ? "Reprint " : "Reimprimir ") + s.number
                        }
                        title={en ? "Reprint" : "Reimprimir"}
                      >
                        <Printer size={18} />
                      </button>
                      {can(user.permissions, "*") &&
                        s.status === "completed" &&
                        Number(s.creditBalance) > 0 && (
                          <button
                            className="text-link"
                            onClick={() => {
                              if (!session) {
                                toast(
                                  en
                                    ? "Open your register to record payments."
                                    : "Abre tu caja para registrar abonos.",
                                  true,
                                );
                                return;
                              }
                              setInstallment({
                                ...s,
                                offlineUuid: crypto.randomUUID(),
                              });
                            }}
                          >
                            {en ? "Record payment" : "Registrar abono"}
                          </button>
                        )}
                      {!can(user.permissions, "*") &&
                        s.sellerId === user.id &&
                        s.status === "completed" &&
                        s.voidRequest?.status !== "pending" && (
                          <button
                            className="text-link"
                            onClick={() =>
                              setRequestingVoid({
                                ...s,
                                operationId: crypto.randomUUID(),
                              })
                            }
                          >
                            {en ? "Request void" : "Solicitar anulación"}
                          </button>
                        )}
                      {can(user.permissions, "sale:manage") &&
                        s.status === "completed" && (
                          <button
                            className="text-link"
                            onClick={() => {
                              if (!session) {
                                toast(
                                  en
                                    ? "Open your register to process returns."
                                    : "Abre tu caja para procesar devoluciones.",
                                  true,
                                );
                                return;
                              }
                              // Un UUID por formulario: si la respuesta se pierde y
                              // se vuelve a guardar, la API devuelve la misma
                              // devolución en vez de repetirla (R9-A01).
                              setReturning({
                                ...s,
                                operationId: crypto.randomUUID(),
                              });
                            }}
                          >
                            {en ? "Return" : "Devolver"}
                          </button>
                        )}
                      {can(user.permissions, "*") &&
                        s.status === "completed" &&
                        !s.returns?.length &&
                        !s.payments?.some(
                          (p: any) =>
                            p.entryType === "installment" &&
                            p.status !== "rejected",
                        ) && (
                          <button
                            className="text-link danger-text"
                            onClick={() => setVoiding(s)}
                          >
                            {en ? "Void" : "Anular"}
                          </button>
                        )}
                    </div>
                  ),
                },
              ]}
            />
          </QueryState>
        </div>
        <SalesFusionPreview
          number={preview?.number}
          total={preview ? saleMoney(preview, preview.total) : undefined}
          status={preview?.status}
          customer={preview?.customerName}
          onOpen={() => preview && setSelected(preview)}
        />
      </div>
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.number || "Venta"}
        wide
      >
        {selected && (
          <>
            {can(user.permissions, "*") && editableNow(selected) && (
              <SaleEditPanel
                key={"edit-" + selected.id}
                sale={selected}
                onSaved={(change) => {
                  setSelected({ ...selected, ...change });
                  void client.invalidateQueries({ queryKey: ["sales"] });
                  toast("Factura corregida.");
                }}
              />
            )}
            {can(user.permissions, "*") && selected.status === "completed" && (
              <SaleCostPanel
                key={"cost-" + selected.id}
                sale={selected}
                onSaved={() => {
                  setSelected(null);
                  void client.invalidateQueries({ queryKey: ["sales"] });
                  toast("Costo corregido. La ganancia se recalculó.");
                }}
              />
            )}
            {can(user.permissions, "sale:manage") && (
              <div className="panel">
                <h3>{en ? "Courier delivery" : "Envío del mensajero"}</h3>
                <p>
                  {en
                    ? "Separate from the invoice total and register."
                    : "Separado del total de la factura y de la caja."}{" "}
                  {selected.courierPaidAt
                    ? en
                      ? "Paid."
                      : "Pagado."
                    : en
                      ? "Payment pending."
                      : "Pendiente de pago."}
                </p>
                {can(user.permissions, "*") &&
                editableNow(selected) &&
                !selected.courierPaidAt ? (
                  <CourierFeeEditor
                    english={en}
                    key={selected.id}
                    saleId={selected.id}
                    initialFee={String(selected.courierFee ?? 0)}
                    initialName={selected.courierName}
                    onSaved={(fee, name) => {
                      setSelected({
                        ...selected,
                        courierFee: fee,
                        courierName: name,
                      });
                      void client.invalidateQueries({ queryKey: ["sales"] });
                    }}
                  />
                ) : (
                  <p>
                    {en ? "Delivery:" : "Envío:"}{" "}
                    {formatMoney(Number(selected.courierFee ?? 0))}
                  </p>
                )}
              </div>
            )}
            {can(user.permissions, "sale:manage") &&
              selected.returns?.map((r: any) => (
                <Button
                  key={r.id}
                  variant="secondary"
                  onClick={() =>
                    download(
                      "/returns/" + r.id + "/credit-note.pdf",
                      r.number + ".pdf",
                    ).catch((e) => toast(e.message, true))
                  }
                >
                  {en ? "Print credit note" : "Imprimir nota"} {r.number}
                </Button>
              ))}
            <DataTable
              rows={selected.items}
              columns={[
                {
                  label: en ? "Product" : "Producto",
                  render: (i) => i.variant.product.name,
                },
                {
                  label: en ? "Variant" : "Variante",
                  render: (i) => attrLabel(i.variant.attributes),
                },
                { label: en ? "Quantity" : "Cantidad", render: (i) => i.qty },
                {
                  label: en ? "Returned" : "Devuelta",
                  render: (i) => i.returnedQty,
                },
                {
                  label: "Total",
                  render: (i) => saleMoney(selected, i.lineTotal),
                },
              ]}
            />
            {can(user.permissions, "*") &&
              selected.status === "completed" && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setReplacingPayments({
                      sale: selected,
                      operationId: crypto.randomUUID(),
                    });
                    setSelected(null);
                  }}
                >
                  {en ? "Correct payment methods" : "Corregir formas de pago"}
                </Button>
              )}
            <h3>{en ? "Recorded payments" : "Pagos registrados"}</h3>
            {selected.hiddenUntilClose && (
              <p>
                {en
                  ? "Visible after closing your register."
                  : "Se ve al cerrar tu caja."}
              </p>
            )}
            {Number(selected.discountTotal) > 0 && (
              <p>
                Descuento: {saleMoney(selected, selected.discountTotal)} · Motivo:{" "}
                {selected.discountReason}
                {selected.discountApprovedName
                  ? ` · ${en ? "Approved by:" : "Autorizó:"} ${selected.discountApprovedName}`
                  : ""}
              </p>
            )}
            {selected.payments.map((p: any) => (
              <div className="payment-list" key={p.id}>
                <div>
                  <span>
                    {METHOD_LABEL[p.method] ??
                      paymentOptions.find((o) => o.value === p.method)?.label ??
                      p.method}{" "}
                    · Recibido: {saleMoney(selected, p.tendered ?? p.amount)}{" "}
                    · Aplicado: {saleMoney(selected, p.amount)} · Cambio:{" "}
                    {saleMoney(selected, p.change ?? 0)}
                    <small>{p.reference || p.approvalCode}</small>
                  </span>
                  <ProofThumb paymentId={p.id} hasProof={p.hasProof} />
                  {p.method === "transfer" &&
                    ["pending_verification", "ok"].includes(p.status) &&
                    can(user.permissions, "*") && (
                      <button
                        className="text-link"
                        onClick={() => {
                          setSelected(null);
                          setCorrectingTransfer(p);
                        }}
                      >
                        {en
                          ? "Correct bank and reference"
                          : "Corregir banco y referencia"}
                      </button>
                    )}
                  {p.method === "transfer" &&
                    p.status === "ok" &&
                    p.entryType === "sale" &&
                    can(user.permissions, "*") && (
                      <button
                        className="text-link"
                        onClick={() => {
                          setSelected(null);
                          setUnverifying(p);
                        }}
                      >
                        {en
                          ? "Undo transfer verification"
                          : "Des-verificar transferencia"}
                      </button>
                    )}
                  {cashSessionMoveKind(p) && can(user.permissions, "*") && (
                    <button
                      className="text-link"
                      onClick={() => {
                        setSelected(null);
                        setMoving(p);
                      }}
                    >
                      {cashSessionMoveKind(p) === "owner-cash"
                        ? en
                          ? "Move owner's cash to an open register"
                          : "Pasar efectivo de la dueña a una caja abierta"
                        : en
                          ? "Move payment to another register"
                          : "Mover cobro a otra caja"}
                    </button>
                  )}
                  {p.entryType === "installment" &&
                    can(user.permissions, "*") && (
                      <label className="text-link proof-upload">
                        {p.hasProof
                          ? en
                            ? "Change photo"
                            : "Cambiar foto"
                          : en
                            ? "Upload photo"
                            : "Subir foto"}
                        <input
                          type="file"
                          className="sr-only"
                          accept="image/jpeg,image/png,image/webp"
                          capture="environment"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              await uploadProof(p, file);
                              setSelected(null);
                              await client.invalidateQueries();
                              toast(
                                en
                                  ? "Payment evidence photo saved."
                                  : "Foto de la evidencia guardada.",
                              );
                            } catch (err: any) {
                              toast(err.message, true);
                            }
                          }}
                        />
                      </label>
                    )}
                  <Badge
                    tone={
                      p.status === "ok"
                        ? "success"
                        : p.status === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {p.status === "ok"
                      ? en
                        ? "Verified"
                        : "Verificado"
                      : p.status === "rejected"
                        ? en
                          ? "Rejected"
                          : "Rechazada"
                        : en
                          ? "Pending verification"
                          : "Pendiente de verificar"}
                  </Badge>
                  {p.method === "transfer" &&
                    p.status === "pending_verification" &&
                    can(user.permissions, "*") && (
                      <button
                        className="text-link"
                        onClick={async () => {
                          try {
                            await post("/payments/" + p.id + "/verify", {});
                            setSelected(null);
                            await client.invalidateQueries();
                            toast(
                              en
                                ? "Transfer verified."
                                : "Transferencia verificada.",
                            );
                          } catch (e: any) {
                            toast(e.message, true);
                          }
                        }}
                      >
                        {en ? "Verify" : "Verificar"}
                      </button>
                    )}
                  {/* Un abono por transferencia que no llegó se rechaza: si no,
                      bloquea para siempre la devolución de la venta
                      (R9-dinero-3-ui). M-3: también la transferencia con la
                      que se pagó la venta; su importe pasa a cobrar. */}
                  {p.method === "transfer" &&
                    p.status === "pending_verification" &&
                    can(user.permissions, "*") && (
                      <button
                        className="text-link danger-text"
                        onClick={() => {
                          setSelected(null);
                          setRejecting(p);
                        }}
                      >
                        {en ? "Reject" : "Rechazar"}
                      </button>
                    )}
                </div>
              </div>
            ))}
            <h3>Total {saleMoney(selected, selected.total)}</h3>
          </>
        )}
      </Modal>
      {can(user.permissions, "*") && replacingPayments && (
        <SalePaymentReplacement
          sale={replacingPayments.sale}
          operationId={replacingPayments.operationId}
          english={en}
          onClose={() => setReplacingPayments(null)}
          onSaved={() => {
            void client.invalidateQueries({ queryKey: ["sales"] });
          }}
        />
      )}
      {voiding && (
        <ConfirmModal
          english={en}
          title={(en ? "Void " : "Anular ") + voiding.number}
          description={
            en
              ? "Only an administrator can do this. The sale is retained with its reason and responsible user, inventory is reversed, and it no longer counts toward sales. An open register is required only if this sale’s register has already closed and the sale included cash: the refund comes from your own register, which must be open with sufficient cash."
              : "Solo un administrador puede hacerlo. La venta se conserva con el motivo y el usuario responsable, se revierte el inventario y deja de contar en ventas. No necesitas abrir caja, salvo en un caso: si la caja de esta venta ya cerró y la venta tuvo efectivo, el reembolso sale de tu propia caja, que debe estar abierta y con efectivo suficiente."
          }
          confirmLabel={en ? "Yes, void sale" : "Sí, anular venta"}
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            await post("/sales/" + voiding.id + "/void", {
              reason,
            });
            await client.invalidateQueries();
            toast(en ? "Sale voided." : "Venta anulada.");
          }}
        />
      )}
      {requestingVoid && (
        <FormModal
          english={en}
          title={
            (en ? "Request void · " : "Solicitar anulación · ") +
            requestingVoid.number
          }
          fields={[
            {
              key: "reasonCode",
              label: en ? "Reason type" : "Tipo de motivo",
              type: "select",
              required: true,
              options: [
                {
                  value: "customer_request",
                  label: en ? "Customer request" : "Solicitud del cliente",
                },
                {
                  value: "duplicate",
                  label: en ? "Duplicate sale" : "Venta duplicada",
                },
                {
                  value: "payment_error",
                  label: en ? "Payment error" : "Error de pago",
                },
                {
                  value: "item_error",
                  label: en ? "Item error" : "Error de artículo",
                },
                { value: "other", label: en ? "Other" : "Otro" },
              ],
            },
            {
              key: "reason",
              label: en ? "Explain the reason" : "Explica el motivo",
              type: "textarea",
              required: true,
            },
          ]}
          onClose={() => setRequestingVoid(null)}
          onSubmit={(data) =>
            post("/sales/" + requestingVoid.id + "/void-requests", {
              operationId: requestingVoid.operationId,
              reasonCode: data.reasonCode,
              reason: data.reason,
            })
          }
        />
      )}
      {rejecting && (
        <ConfirmModal
          english={en}
          title={
            (en ? "Reject transfer of " : "Rechazar transferencia de ") +
            formatMoney(rejecting.amount)
          }
          description={
            rejecting.entryType === "sale"
              ? en
                ? "Use when the money did not reach the bank. The goods were already delivered: the amount becomes a customer receivable and no longer counts in the register; record a payment when it is received."
                : "Úsalo cuando el dinero no llegó al banco. La mercancía ya se entregó: el importe pasa a cuenta por cobrar del cliente y deja de contar en la caja; cuando pague, registra un abono."
              : en
                ? "Use when the money did not reach the bank. This payment does not reduce the debt or enter the register; if the customer pays again, record a new payment."
                : "Úsalo cuando el dinero no llegó al banco. El abono no descuenta la deuda ni entra a la caja; si el cliente vuelve a pagar, registra un abono nuevo."
          }
          confirmLabel={en ? "Confirm" : "Confirmar"}
          onClose={() => setRejecting(null)}
          onConfirm={async (reason) => {
            await post("/payments/" + rejecting.id + "/reject", { reason });
            await client.invalidateQueries();
            toast(en ? "Transfer rejected." : "Transferencia rechazada.");
          }}
        />
      )}
      {correctingTransfer && (
        <FormModal
          english={en}
          title={
            en
              ? "Correct transfer reference"
              : "Corregir referencia de transferencia"
          }
          notice={
            en
              ? "The correction is recorded in the audit log. The payment amount and status do not change."
              : "La corrección queda en la bitácora. El importe y el estado del pago no cambian."
          }
          fields={[
            {
              key: "bank",
              label: en ? "Correct bank" : "Banco correcto",
              required: true,
            },
            {
              key: "reference",
              label: en ? "Correct reference" : "Referencia correcta",
              required: true,
            },
            {
              key: "reason",
              label: en ? "Reason for correction" : "Motivo de la corrección",
              type: "textarea",
              required: true,
            },
          ]}
          initial={{
            bank: correctingTransfer.bank ?? "",
            reference: correctingTransfer.reference ?? "",
          }}
          onClose={() => setCorrectingTransfer(null)}
          onSubmit={async (data) => {
            await post(
              "/payments/" + correctingTransfer.id + "/correct-transfer",
              {
                bank: data.bank,
                reference: data.reference,
                reason: data.reason,
                expectedBank: correctingTransfer.bank ?? null,
                expectedReference: correctingTransfer.reference ?? null,
              },
            );
            await client.invalidateQueries();
          }}
        />
      )}
      {unverifying && (
        <FormModal
          english={en}
          title={
            en ? "Undo transfer verification" : "Des-verificar transferencia"
          }
          notice={
            en
              ? "The transfer returns to pending verification and no longer counts as collected. This is recorded in the audit log."
              : "La transferencia vuelve a «por verificar» y deja de contar como cobrada. Queda en la bitácora."
          }
          fields={[
            {
              key: "reason",
              label: en ? "Reason" : "Motivo",
              type: "textarea",
              required: true,
            },
          ]}
          onClose={() => setUnverifying(null)}
          onSubmit={async (data) => {
            await post("/payments/" + unverifying.id + "/unverify", {
              reason: data.reason,
            });
            setUnverifying(null);
            await client.invalidateQueries();
          }}
        />
      )}
      {moving && (
        <FormModal
          english={en}
          title={
            cashSessionMoveKind(moving) === "owner-cash"
              ? en
                ? "Move owner's cash to an open register"
                : "Pasar efectivo de la dueña a una caja abierta"
              : en
                ? "Move payment to another register"
                : "Mover cobro a otra caja"
          }
          notice={
            cashSessionMoveKind(moving) === "owner-cash"
              ? en
                ? "Choose the open register that actually received this cash. The change is recorded in the audit log."
                : "Elige la caja abierta que recibió este efectivo. El cambio queda en la bitácora."
              : en
                ? "The payment moves to another register. The sale, debt and inventory do not change. This is recorded in the audit log."
                : "El cobro cambia de caja. La venta, la deuda y el inventario no cambian. Queda en la bitácora."
          }
          fields={[
            {
              key: "cashSessionId",
              label: en ? "Destination register" : "Caja destino",
              type: "select",
              required: true,
              options: (cashSessionMoveKind(moving) === "owner-cash"
                ? openMoveDestinations(cashSessionsForMove.data || [])
                : cashSessionsForMove.data || []
              )
                .filter((s: any) => s.id !== moving.cashSessionId)
                .map((s: any) => ({
                  label: `${s.registerName ?? (en ? "Register" : "Caja")} · ${s.closedAt ? (en ? "closed" : "cerrada") : en ? "open" : "abierta"} · ${new Date(s.openedAt).toLocaleString(en ? "en-US" : "es-DO")}`,
                  value: s.id,
                })),
            },
            {
              key: "reason",
              label: en ? "Reason" : "Motivo",
              type: "textarea",
              required: true,
            },
          ]}
          onClose={() => setMoving(null)}
          onSubmit={async (data) => {
            await post("/payments/" + moving.id + "/move-cash-session", {
              cashSessionId: data.cashSessionId,
              reason: data.reason,
            });
            setMoving(null);
            await client.invalidateQueries();
          }}
        />
      )}
      {returning && (
        <FormModal
          english={en}
          title={(en ? "Return · " : "Devolución · ") + returning.number}
          fields={[
            {
              key: "saleItemId",
              label: en ? "Item to return" : "Artículo a devolver",
              type: "select",
              required: true,
              options: returning.items
                .filter((i: any) => Number(i.returnedQty) < Number(i.qty))
                .map((i: any) => ({
                  label:
                    i.variant.product.name +
                    " · " +
                    attrLabel(i.variant.attributes),
                  value: i.id,
                })),
            },
            // Paso de 0.001 como las existencias: con el paso de 0.01 y el
            // mínimo de 0.001, el navegador rechazaba devolver 1 unidad
            // («valores válidos: 0.991 y 1.001») (R9-dinero-3-ui).
            {
              ...requiredNumber("qty", en ? "Quantity" : "Cantidad", 1),
              min: 0.001,
              step: "0.001",
            },
            {
              key: "reason",
              label: en ? "Reason" : "Motivo",
              type: "textarea",
              required: true,
            },
            {
              key: "refundMethod",
              label: en ? "Refund method" : "Método de reembolso",
              type: "select",
              required: true,
              initial: "cash",
              options: [
                ...paymentOptions.map((o) => ({
                  ...o,
                  label: en
                    ? (
                        {
                          cash: "Cash",
                          card: "Card",
                          transfer: "Transfer",
                        } as Record<string, string>
                      )[o.value]
                    : o.label,
                })),
                {
                  label: en ? "Credit note" : "Nota de crédito",
                  value: "credit_note",
                },
              ],
            },
            {
              key: "restock",
              label: en
                ? "Return to sellable stock"
                : "Reingresar al stock vendible",
              type: "checkbox",
              initial: true,
            },
            {
              key: "opened",
              label: en ? "Opened product" : "Producto abierto",
              type: "checkbox",
            },
            {
              key: "damaged",
              label: en ? "Damaged product" : "Producto dañado",
              type: "checkbox",
            },
          ]}
          onClose={() => setReturning(null)}
          onSubmit={(data) =>
            post("/returns", {
              operationId: returning.operationId,
              saleId: returning.id,
              cashSessionId: session.id,
              reason: data.reason,
              refundMethod: data.refundMethod,
              items: [
                {
                  saleItemId: data.saleItemId,
                  qty: data.qty,
                  restock: data.restock,
                  opened: data.opened,
                  damaged: data.damaged,
                },
              ],
            })
          }
        />
      )}
      {installment && (
        <FormModal
          english={en}
          title={
            (en
              ? "Record credit / cash-on-delivery payment · "
              : "Registrar pago de crédito / contraentrega · ") +
            installment.number
          }
          fields={[
            {
              ...requiredNumber(
                "amount",
                en ? "Payment amount" : "Monto del abono",
              ),
              max: Number(installment.creditBalance),
            },
            {
              key: "method",
              label: en ? "Method" : "Método",
              type: "select",
              required: true,
              initial: "cash",
              options: paymentOptions.map((o) => ({
                ...o,
                label: en
                  ? (
                      {
                        cash: "Cash",
                        card: "Card",
                        transfer: "Transfer",
                      } as Record<string, string>
                    )[o.value]
                  : o.label,
              })),
            },
            {
              key: "bank",
              label: en ? "Bank (transfer)" : "Banco (transferencia)",
            },
            {
              key: "reference",
              label: en ? "Reference (transfer)" : "Referencia (transferencia)",
            },
            {
              key: "cardLast4",
              label: en
                ? "Last 4 digits (card)"
                : "Últimos 4 dígitos (tarjeta)",
            },
            {
              key: "approvalCode",
              label: en ? "Approval (card)" : "Aprobación (tarjeta)",
            },
          ]}
          onClose={() => setInstallment(null)}
          onSubmit={(data) =>
            post("/sales/" + installment.id + "/installments", {
              amount: data.amount,
              method: data.method,
              ...(data.method === "card"
                ? { cardLast4: data.cardLast4, approvalCode: data.approvalCode }
                : data.method === "transfer"
                  ? { bank: data.bank, reference: data.reference }
                  : {}),
              cashSessionId: session.id,
              offlineUuid: installment.offlineUuid,
            })
          }
        />
      )}
    </section>
  );
}

// Avisos de facturas por Telegram: estado de la cola y prueba de conexión.
// El token y el chat sólo viven en las variables del servidor.
function TelegramNotices() {
  const en = useLanguage() === "en";
  const user = useStore((s) => s.user)!;
  const admin = can(user.permissions, "*");
  const client = useQueryClient();
  const [sending, setSending] = useState(false);
  const status = useQuery({
    queryKey: ["notifications-status"],
    queryFn: () => api("/notifications/status"),
    enabled: admin,
    refetchInterval: 15000,
  });
  const data = status.data as
    | {
        enabled: boolean;
        pending: number;
        sent: number;
        failed: number;
        lastError: { message: string } | null;
      }
    | undefined;
  const test = async () => {
    setSending(true);
    try {
      const r = await post("/notifications/telegram/test", {});
      toast(r.message, !r.queued);
      await client.invalidateQueries({ queryKey: ["notifications-status"] });
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setSending(false);
    }
  };
  return (
    <section className="telegram-card" aria-labelledby="telegram-title">
      <div className="panel-heading">
        <h3 id="telegram-title">{en ? "Invoice notices via Telegram" : "Avisos de facturas por Telegram"}</h3>
        {data && (
          <Badge tone={data.enabled ? "success" : "neutral"}>
            {data.enabled ? (en ? "Enabled" : "Activados") : (en ? "Disabled" : "Desactivados")}
          </Badge>
        )}
      </div>
      <p>
        {en ? "Every invoice, void, return, collection and register closing is sent to the management Telegram group. No customer ID, phone, email or address is included." : "Cada factura, anulación, devolución, cobro y cierre de caja llega al grupo de Telegram de la administración. Sin cédula, teléfono, correo ni dirección del cliente."}
      </p>
      {data?.enabled ? (
        <p>
          {en ? "Sent:" : "Enviados:"} <strong>{data.sent}</strong> · {en ? "Pending:" : "Pendientes:"}{" "}
          <strong>{data.pending}</strong> · {en ? "Failed:" : "Fallidos:"}{" "}
          <strong>{data.failed}</strong>
          {data.lastError && (
            <>
              <br />
              <small>{en ? "Last error:" : "Último error:"} {data.lastError.message}</small>
            </>
          )}
        </p>
      ) : (
        <ol>
          <li>{en ? "In Telegram, create the bot with @BotFather (/newbot)." : "En Telegram, crea el bot con @BotFather (/newbot)."}</li>
          <li>{en ? "Add the bot to the private management group." : "Agrega el bot al grupo privado de la administración."}</li>
          <li>
            {productTenancyRequired(import.meta.env.VITE_PRODUCT_TENANCY)
              ? "Pide a soporte de Norexos que active los avisos por Telegram para tu empresa."
              : "En Render (API), pon TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID y vuelve a desplegar."}
          </li>
        </ol>
      )}
      {admin && (
        <Button variant="secondary" onClick={test} disabled={sending}>
          {sending ? (en ? "Sending…" : "Enviando…") : (en ? "Send test message" : "Enviar mensaje de prueba")}
        </Button>
      )}
    </section>
  );
}

// «Restablecer contraseña» de otra persona (sólo administración). La temporal
// generada se muestra una sola vez; nunca se guarda en el equipo.
function ResetPassword({
  target,
  onClose,
}: {
  target: any;
  onClose: () => void;
}) {
  const [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState<{ temporaryPassword?: string } | null>(null);
  const policy = passwordPolicyForRole(target.role?.name);
  const cashier = policy === "cashier-six-digits";
  const client = useQueryClient();
  const result = useRef<HTMLDivElement>(null);
  // El foco va al resultado (la temporal y lo que ocurrió) para que se lea
  // en voz alta y no quede en un botón que ya no existe.
  useEffect(() => {
    if (done) result.current?.focus();
  }, [done]);
  return (
    <Modal
      open
      onClose={onClose}
      title={"Restablecer contraseña · " + target.name}
    >
      {done ? (
        <div className="reset-password-result">
          <div
            ref={result}
            tabIndex={-1}
            role="status"
            className="reset-password-summary"
            data-testid="reset-password-summary"
          >
            {done.temporaryPassword && (
              <>
                <p>
                  Contraseña temporal de {target.name}. Dásela en persona; no se
                  volverá a mostrar.
                </p>
                <code
                  className="temporary-password"
                  data-testid="temporary-password"
                >
                  {done.temporaryPassword}
                </code>
              </>
            )}
            <p>
              {target.name} deberá crear su propia contraseña la próxima vez que
              entre. Sus sesiones abiertas se cerraron y ya no está bloqueada
              por intentos fallidos.
            </p>
          </div>
          <div className="modal-footer">
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              password &&
              passwordChangeError(password, password, "", "required", policy)
            ) {
              setError(
                cashier
                  ? passwordChangeError(
                      password,
                      password,
                      "",
                      "required",
                      policy,
                    )
                  : "La contraseña temporal debe cumplir las cinco reglas, o deja el campo vacío para que el sistema genere una.",
              );
              return;
            }
            setBusy(true);
            setError("");
            try {
              const result = await post(
                `/users/${target.id}/reset-password`,
                password ? { password } : {},
              );
              setPassword("");
              setDone({ temporaryPassword: result.temporaryPassword });
              await client.invalidateQueries();
            } catch (e) {
              setError(businessErrorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>
            Úsalo si {target.name} olvidó su contraseña o quedó bloqueada. Esto
            cierra sus sesiones abiertas, quita el bloqueo por intentos fallidos
            y le pide crear su propia contraseña al entrar.
          </p>
          <label className="field">
            <span>
              {cashier
                ? "Contraseña temporal de 6 números (opcional)"
                : "Contraseña temporal (opcional)"}
            </span>
            {/* Es de un solo uso y de otra persona: el navegador no debe
                ofrecer guardarla como la contraseña de la administradora. */}
            <input
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode={cashier ? "numeric" : "text"}
              minLength={cashier ? 6 : undefined}
              maxLength={cashier ? 6 : 128}
              pattern={cashier ? "[0-9]{6}" : undefined}
              title={cashier ? "Escribe exactamente 6 números." : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <small>
              {cashier
                ? "Déjala vacía para que el sistema genere una temporal. Si la escribes, usa exactamente 6 números; no uses secuencias ni números repetidos."
                : "Déjala vacía y el sistema genera una segura. Si la escribes: 12 o más caracteres con mayúscula, minúscula, número y símbolo."}
            </small>
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-footer">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="danger" disabled={busy}>
              {busy ? "Procesando…" : "Restablecer contraseña"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
const CONFIG_MODE_KEY = "nexora-config-mode";
// Modo visual por equipo (localStorage): la caja de este equipo no cambia.
function VisualModeSwitch() {
  const [on, setOn] = useState(() => readVisual() === "impacto");
  return (
    <div className="visual-switch">
      <h2>Modo visual: Impacto</h2>
      <p>
        Más movimiento y profundidad en la entrada, el resumen, los reportes y
        la administración de este equipo. El punto de venta no cambia y nada se
        mueve si el equipo pide «reducir movimiento».
      </p>
      <label className="check-field">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setVisual(e.target.checked ? "impacto" : "estandar");
            setOn(e.target.checked);
          }}
        />
        <span>Activar el modo Impacto en este equipo</span>
      </label>
      <p>
        <a href="#demo">Abrir la demostración</a> (datos de ejemplo, no son de
        tu negocio).
      </p>
    </div>
  );
}
export function Configuration() {
  const ot = useOperationsText();
  const en = useLanguage() === "en";
  const user = useStore((s) => s.user)!;
  const query = useQuery({
    queryKey: ["settings", user.branchId],
    queryFn: () => api("/settings"),
  });
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => api("/users"),
    enabled: can(user.permissions, "*"),
  });
  const roles = useQuery({
    queryKey: ["roles"],
    queryFn: () => api("/roles"),
    enabled: can(user.permissions, "*"),
  });
  const logs = useQuery({
    queryKey: ["audit"],
    queryFn: () => api("/audit-log"),
    enabled: can(user.permissions, "*"),
  });
  const [editing, setEditing] = useState(false),
    [newUser, setNewUser] = useState(false),
    [userEdit, setUserEdit] = useState<any>(null),
    [passwordReset, setPasswordReset] = useState<any>(null),
    [roleEdit, setRoleEdit] = useState<any>(null),
    // El aviso de cupo de equipos abre directo la pestaña «Equipos».
    [tab, setTab] = useState(() => {
      try {
        const wanted = sessionStorage.getItem("nexora-config-tab");
        sessionStorage.removeItem("nexora-config-tab");
        return wanted || "business";
      } catch {
        return "business";
      }
    }),
    // Producto: «Básico» por defecto (empresa nueva); la tienda no cambia.
    [mode, setMode] = useState(() => {
      try {
        return localStorage.getItem(CONFIG_MODE_KEY) ?? "basic";
      } catch {
        return "basic";
      }
    });
  const client = useQueryClient();
  const product = productTenancyRequired(import.meta.env.VITE_PRODUCT_TENANCY);
  const basic = product && mode === "basic";
  if (!can(user.permissions, "*"))
    return can(user.permissions, "sale:manage") ? (
      <Equipment />
    ) : (
      <Empty
        title={ot("Configuración del administrador")}
        description={ot("Pide al administrador que realice estos cambios.")}
      />
    );
  const fields: Field[] = [
    { key: "name", label: ot("Nombre del negocio"), required: true },
    { key: "legalId", label: "RNC" },
    { key: "address", label: ot("Dirección") },
    { key: "phone", label: ot("Teléfono") },
    // Encabezado de lo impreso (tienda).
    { key: "branchName", label: "Sucursal" },
    { key: "receiptFooter", label: "Mensaje al pie del ticket (opcional)" },
    { key: "phone2", label: "Teléfono 2 / WhatsApp" },
    {
      key: "autoPrintReceipt",
      label: ot("Imprimir el recibo automáticamente al cobrar"),
      type: "checkbox",
    },
    ...(product
      ? [
          {
            key: "dailySummaryEnabled",
            label: "Recibir por correo el resumen diario con IA",
            type: "checkbox" as const,
            help: "Apagado por defecto. Se envía después de las 8:00 p. m. al primer administrador verificado de esta sucursal.",
          },
        ]
      : []),
    {
      key: "usdRate",
      label: ot("Tasa del dólar (RD$ por US$)"),
      help: ot("Vacío: no se cuentan dólares."),
    },
    {
      key: "eurRate",
      label: ot("Tasa del euro (RD$ por €)"),
      help: ot("Vacío: el cuadre no muestra euros."),
    },
    {
      key: "transferAccounts",
      label: ot("Cuentas de banco para transferencias (una por línea)"),
      type: "textarea",
      help: "Ej.: Banco Principal ···3620. La caja elige de esta lista.",
    },
    {
      key: "cardTerminals",
      label: ot("Terminales de tarjeta (uno por línea)"),
      type: "textarea",
      help: "Ej.: Verifone mostrador. Vacío: la caja no pregunta.",
    },
    requiredNumber("sellerDiscountLimit", "Descuento máximo del vendedor (%)"),
    requiredNumber("cardFeePercent", "Comisión bancaria (%)"),
    requiredNumber("returnDays", "Plazo de devolución (días)"),
    requiredNumber("idleDays", "Días sin rotación", 60),
    requiredNumber("expiryDays", "Alerta de vencimiento (días)", 60),
    requiredNumber("lowMargin", "Margen bajo (%)"),
    requiredNumber("cashDifferenceLimit", "Alerta de diferencia en caja"),
    {
      ...requiredNumber(
        "returnCashAlertLimit",
        "Alerta de devolución en efectivo de gerencia (RD$)",
        2000,
      ),
      help: "Si alguien que no es la dueña devuelve en efectivo este monto o más, la dueña recibe un aviso. La devolución no se bloquea.",
    },
    {
      ...requiredNumber(
        "shortfallWeekLimit",
        "Alerta de faltantes de una persona en 7 días (RD$)",
        500,
      ),
      help: "Suma de los faltantes de caja (efectivo y tarjeta) de una misma persona en los últimos 7 días. Al llegar a este monto, la dueña recibe un aviso. El cierre no se bloquea.",
    },
    {
      ...requiredNumber(
        "expenseAlertLimit",
        "Alerta de gasto alto de gerencia (RD$)",
        5000,
      ),
      help: "Si alguien que no es la dueña registra un gasto de este monto o más, la dueña recibe un aviso. El gasto se guarda igual.",
    },
    {
      key: "receiptWidth",
      label: ot("Ancho de ticket"),
      type: "select",
      options: [
        { label: "80 mm", value: "80" },
        { label: "58 mm", value: "58" },
      ],
    },
    requiredNumber("sessionTimeoutMinutes", "Inactividad (minutos)", 30),
    {
      ...requiredNumber(
        "creditApprovalThreshold",
        "Crédito por venta que requiere gerente (RD$)",
        1000,
      ),
      help: "0 = siempre pedir PIN de gerente. Pon un monto alto (ej. 1000000) para no pedir PIN por monto.",
    },
    {
      ...requiredNumber(
        "receivableShiftLimit",
        "Crédito y contraentrega por turno sin PIN de gerente (RD$)",
        3000,
      ),
      help: "Suma de todos los clientes del turno. 0 = siempre pedir PIN de gerente. Pon un monto alto (ej. 1000000) para no pedir PIN por monto.",
    },
    {
      ...requiredNumber(
        "cashMovementApprovalLimit",
        "Salidas de efectivo por turno sin PIN de gerente (RD$)",
        1000,
      ),
      help: "Retiros y vales de la cajera. Por encima, se pide el PIN de un gerente.",
    },
    {
      key: "allowNegativeStock",
      label:
        ot("Permitir stock negativo en productos sin lote obligatorio (con advertencia)"),
      type: "checkbox",
    },
    {
      key: "allowOfflineSales",
      label: ot("Permitir ventas sin conexión (riesgo entre varias cajas)"),
      help: "Desactivado evita vender la misma última unidad desde dos equipos sin conexión: dos laptops offline no pueden reservarla entre sí. Actívalo sólo si aceptas revisar conflictos al reconectar.",
      type: "checkbox",
    },
    {
      key: "blockZeroCostSales",
      label: ot("No vender productos sin costo"),
      help: "Activado, la caja rechaza un producto con costo 0 hasta que administración lo complete (los servicios sí se venden). Revisa antes Inventario › Productos sin costo.",
      type: "checkbox",
    },
    requiredNumber(
      "unusualDiscountPercent",
      "Alerta de descuento inusual (%)",
      25,
    ),
    requiredNumber(
      "lowSalesDropPercent",
      "Caída frente al promedio de 3 meses (%)",
      50,
    ),
    requiredNumber(
      "unusualDiscountCount",
      "Descuentos por vendedor al día para alertar",
      10,
    ),
    {
      key: "allowCreditSales",
      label: ot("Habilitar ventas a crédito con cliente y vencimiento"),
      type: "checkbox",
      help: "Con esto apagado, todo crédito de un cajero pide PIN, sin importar el monto.",
    },
    {
      key: "ncfMode",
      label: ot("Preparación de NCF"),
      type: "select",
      initial: "disabled",
      options: [
        { label: "Desactivada", value: "disabled" },
        { label: "Preparar solicitud (sin emisión fiscal)", value: "prepared" },
        {
          label: "NCF por venta desde las secuencias declaradas (B01/B02)",
          value: "sequences",
        },
      ],
    },
    {
      key: "taxIncluded",
      label: ot("Precios con ITBIS incluido"),
      type: "checkbox",
    },
  ];
  const ncfOn = (v: Record<string, any>) => v.ncfOn === true;
  const basicFields = (values: Record<string, any>): Field[] => [
    { key: "name", label: "Nombre del negocio", required: true },
    { key: "phone", label: "Teléfono" },
    { key: "address", label: "Dirección" },
    { key: "taxIncluded", label: "Precios con ITBIS incluido", type: "checkbox" },
    {
      key: "requireCustomer",
      label: "Pedir cliente en cada venta",
      type: "checkbox",
      help: "Apagado: la venta queda a nombre de «Consumidor final».",
    },
    fields.find((f) => f.key === "receiptWidth")!,
    ...(product
      ? [fields.find((f) => f.key === "dailySummaryEnabled")!]
      : []),
    fields.find((f) => f.key === "usdRate")!,
    {
      key: "ncfOn",
      // INI-02: «prepared» no asigna NCF; solo «sequences» emite.
      label:
        query.data?.ncfMode === "sequences"
          ? "Emito comprobante fiscal (NCF) con RNC"
          : "Preparar solicitudes de NCF con RNC",
      type: "checkbox",
      help:
        query.data?.ncfMode === "sequences"
          ? "El NCF se asigna al cobrar con tus secuencias."
          : "No emite NCF: el ticket sigue siendo interno hasta configurar las secuencias de NCF en Avanzado.",
    },
    ...(ncfOn(values) ? [{ key: "legalId", label: "RNC" }] : []),
  ];
  const initial = {
    ...DEFAULT_SETTINGS,
    ...query.data,
    logo: undefined,
    branchName: query.data?.branchName ?? "",
    phone2: query.data?.phone2 ?? "",
    autoPrintReceipt: !!query.data?.autoPrintReceipt,
    dailySummaryEnabled: query.data?.dailySummaryEnabled === true,
    requireCustomer: query.data?.requireCustomer === true,
    allowOfflineSales: query.data?.allowOfflineSales === true,
    blockZeroCostSales: query.data?.blockZeroCostSales === true,
    usdRate: query.data?.usdRate ?? "",
    eurRate: query.data?.eurRate ?? "",
    transferAccounts: (query.data?.transferAccounts ?? []).join("\n"),
    cardTerminals: (query.data?.cardTerminals ?? []).join("\n"),
    ncfOn: (query.data?.ncfMode ?? "disabled") !== "disabled",
  };
  return (
    <PremiumWorkspace area="configuration">
      <Heading
        eyebrow={en ? "YOUR BUSINESS, WITH CLARITY" : "TU NEGOCIO, CON CLARIDAD"}
        title={ot("A la medida de tu negocio")}
        caption={ot("Define cómo trabaja tu tienda, desde los impuestos hasta los permisos.")}
      />
      <div className="settings-workspace-layout">
      <div className="tabs outside">
        {[
          ["business", "Negocio y reglas"],
          ["users", "Usuarios y permisos"],
          ["audit", "Bitácora"],
          ["equipment", "Equipos"],
          ["appearance", "Apariencia"],
        ].map(([id, label]) => (
          <button
            type="button"
            className={tab === id ? "active" : ""}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            key={id}
          >
            {ot(label)}
          </button>
        ))}
        </div>
      {product && tab === "business" && (
        <div className="config-mode" role="group" aria-label="Vista de la configuración">
          {[
            ["basic", "Básico"],
            ["advanced", "Avanzado"],
          ].map(([id, label]) => (
            <Button
              key={id}
              variant="secondary"
              className={mode === id ? "active" : ""}
              aria-pressed={mode === id}
              onClick={() => {
                setMode(id);
                try {
                  localStorage.setItem(CONFIG_MODE_KEY, id);
                } catch {
                  // Sin almacenamiento: vale para esta visita.
                }
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
        <div className="panel lumina-settings-content">
        {tab === "equipment" ? (
          <Equipment />
        ) : tab === "appearance" ? (
          <VisualModeSwitch />
        ) : tab === "business" ? (
          <QueryState english={en} query={query}>
            <div className="settings-summary">
              <div>
                <Badge tone="violet">{ot("República Dominicana · RD$")}</Badge>
                <h2>{query.data?.name}</h2>
                <p>
                  {query.data?.address || ot("Configura la dirección de tu tienda")}
                </p>
                <p>
                  ITBIS 18% {query.data?.taxIncluded ? (en ? "included" : "incluido") : (en ? "additional" : "adicional")}{" "}
                  · {en ? "Receipt" : "Ticket"} {query.data?.receiptWidth} mm
                </p>
                <p>
                  {query.data?.ncfMode === "sequences"
                    ? "NCF por venta activo: cada venta emite su NCF (B01/B02). e-CF en pausa."
                    : "Sin NCF por venta: los recibos son internos. e-CF en pausa."}
                </p>
              </div>
              <Button
                className="lumina-primary-action"
                onClick={() => setEditing(true)}
              >
                <Pencil size={16} />
                {ot("Editar configuración")}</Button>
            </div>
            {!basic && (
            <div className="settings-rules">
              {[
                [ot("Descuento vendedor"), query.data?.sellerDiscountLimit + "%"],
                [ot("Sin rotación"), query.data?.idleDays + (en ? " days" : " días")],
                [ot("Por vencer"), query.data?.expiryDays + (en ? " days" : " días")],
                [ot("Margen bajo"), query.data?.lowMargin + "%"],
                [ot("Devolución"), query.data?.returnDays + (en ? " days" : " días")],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            )}
            {!basic && (Number(query.data?.creditApprovalThreshold) === 0 ||
              Number(query.data?.receivableShiftLimit) === 0) && (
              <p className="cod-hint" role="note">
                {ot("Algún tope de crédito está en 0: esto significa pedir siempre el PIN de gerente para ese control. Si no buscas ese resultado, escribe un monto alto, por ejemplo RD$ 1,000,000.")}</p>
            )}
            {!basic && query.data?.allowCreditSales !== true && (
              <p className="cod-hint" role="note">
                {ot("Las ventas a crédito están deshabilitadas: todo crédito de un cajero pide PIN de gerente.")}</p>
            )}
            {query.data?.usdRateHeld?.rate && (
              <div className="cod-hint" role="alert">
                <p>
                  La tasa automática del dólar saltó{" "}
                  {query.data.usdRateHeld.percent} %: de RD${" "}
                  {query.data.usdRateHeld.before} a RD${" "}
                  {query.data.usdRateHeld.rate}. No se aplicó; los precios en
                  dólares siguen con la tasa anterior. Revisa la fuente (
                  {query.data.usdRateHeld.source}) antes de confirmarla.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await mutate("/settings/usd-rate/confirm", {
                        rate: Number(query.data.usdRateHeld.rate),
                      });
                      toast("Tasa del dólar aplicada.");
                      await client.invalidateQueries();
                    } catch (e: any) {
                      toast(e.message, true);
                    }
                  }}
                >
                  Confirmar y aplicar RD$ {query.data.usdRateHeld.rate}
                </Button>
              </div>
            )}
            {Number(query.data?.usdRateLowMargin?.count) > 0 && (
              <p className="cod-hint" role="alert">
                Atención: {query.data.usdRateLowMargin.count} precio
                {Number(query.data.usdRateLowMargin.count) === 1
                  ? " queda"
                  : "s quedan"}{" "}
                con margen menor de 15 % después de aplicar la tasa del dólar.
                Revisa sus costos y precios.
              </p>
            )}
            {basic ? (
              <>
                <StoreSettings logoOnly />
                {query.data?.ncfMode && query.data.ncfMode !== "disabled" && (
                  <NcfSequenceSettings />
                )}
              </>
            ) : (
              <>
                <StoreSettings />
                {product && <SupportAccessCard />}
                {product && <BranchSettings />}
                <NcfSequenceSettings />
                <TelegramNotices />
                {/* El producto no tiene respaldo a Drive por empresa (sin /backups). */}
                {!product && <DriveBackupCard />}
                <AiUsageCard />
                <IncentiveRates />
                <CashierSurveySummary />
              </>
            )}
          </QueryState>
        ) : tab === "users" ? (
          <>
            <div className="panel-heading">
              <h2>Equipo de tu tienda</h2>
              <Button
                className="lumina-primary-action"
                onClick={() => setNewUser(true)}
              >
                <Plus size={17} />
                {ot("Crear usuario")}</Button>
            </div>
            <QueryState english={en} query={users}>
              <DataTable english={en}
                rows={users.data || []}
                columns={[
                  { label: ot("Nombre"), render: (u) => <strong>{u.name}</strong> },
                  {
                    label: ot("Usuario"),
                    render: (u) => u.username || "Pendiente",
                  },
                  {
                    label: ot("Rol"),
                    render: (u) => <Badge tone="violet">{u.role.name}</Badge>,
                  },
                  {
                    label: ot("Estado"),
                    render: (u) => (u.active ? ot("Activo") : ot("Inactivo")),
                  },
                  {
                    label: ot("Acción"),
                    render: (u) => (
                      <div className="inline-actions">
                        <button
                          className="text-link"
                          onClick={() => setUserEdit(u)}
                        >
                          {ot("Editar")}</button>
                        {u.id !== user.id && (
                          <button
                            className="text-link"
                            onClick={() => setPasswordReset(u)}
                          >
                            {ot("Restablecer contraseña")}</button>
                        )}
                        {u.id !== user.id && (
                          <button
                            className="text-link"
                            onClick={async () => {
                              try {
                                await mutate(
                                  "/users/" + u.id,
                                  { active: !u.active },
                                  "PATCH",
                                );
                                await client.invalidateQueries();
                              } catch (e: any) {
                                toast(e.message, true);
                              }
                            }}
                          >
                            {u.active ? ot("Desactivar") : ot("Activar")}
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </QueryState>
            <div className="panel-heading">
              <h2>{ot("Permisos por rol")}</h2>
            </div>
            <div className="roles-list">
              {roles.data?.map((r: any) => (
                <button key={r.id} onClick={() => setRoleEdit(r)}>
                  <strong>{r.name}</strong>
                  <small>{r.permissions.join(", ")}</small>
                  <Pencil size={17} />
                </button>
              ))}
            </div>
          </>
        ) : (
          <QueryState english={en} query={logs}>
            <DataTable english={en}
              rows={logs.data || []}
              columns={[
                {
                  label: ot("Fecha"),
                  render: (l) =>
                    new Date(l.createdAt).toLocaleString("es-DO", {
                      timeZone: "America/Santo_Domingo",
                    }),
                },
                {
                  label: ot("Usuario"),
                  render: (l) =>
                    users.data?.find((u: any) => u.id === l.userId)?.name ||
                    l.userId,
                },
                {
                  label: "Acción",
                  render: (l) => (
                    <Badge>
                      {l.action === "support.read"
                        ? `Soporte de Norexos consultó ${String(l.after?.ruta ?? "").includes("reports") ? "un reporte" : String(l.after?.ruta ?? "").includes("dashboard") ? "el resumen" : "una pantalla"}`
                        : l.action === "support.enable"
                          ? "Permitió soporte de Norexos"
                          : l.action === "support.disable"
                            ? "Quitó acceso de soporte"
                            : l.action === "support.expired"
                              ? "Venció el acceso de soporte"
                              : l.action}
                    </Badge>
                  ),
                },
                { label: "Entidad", render: (l) => l.entity },
                {
                  label: ot("Referencia"),
                  render: (l) => <small>{l.entityId}</small>,
                },
                {
                  label: en ? "Kept proof" : "Comprobante conservado",
                  render: (l) =>
                    (l.before?.proofEvidenceIds ?? []).map((id: string) => (
                      <ProofThumb
                        key={id}
                        paymentId={id}
                        hasProof
                        path={"/audit-log/proofs/" + id}
                      />
                    )),
                },
              ]}
            />
          </QueryState>
        )}
        {tab === "audit" && <KeptProofs english={en} />}
        </div>
      </div>
      {editing && (
        <FormModal
          title="Configuración del negocio"
          fields={basic ? basicFields : fields}
          initial={initial}
          onClose={() => setEditing(false)}
          onSubmit={(values) => {
            // Básico solo edita unos campos: el resto viaja tal como está.
            const { ncfOn: _ncfOn, ...data } = basic
              ? {
                  ...initial,
                  ...values,
                  ncfMode: values.ncfOn
                    ? initial.ncfOn
                      ? initial.ncfMode
                      : "prepared"
                    : "disabled",
                }
              : values;
            // Tasa vacía = sin divisa.
            const rate = (v: unknown) =>
              v === "" || v === null || v === undefined ? null : Number(v);
            const lines = (v: unknown) =>
              String(v ?? "")
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean);
            return mutate(
              "/settings",
              {
                ...data,
                usdRate: rate(data.usdRate),
                eurRate: rate(data.eurRate),
                transferAccounts: lines(data.transferAccounts),
                cardTerminals: lines(data.cardTerminals),
                currency: "DOP",
              },
              "PUT",
            );
          }}
        />
      )}
      {newUser && (
        <FormModal english={en}
          title={ot("Crear usuario")}
          fields={(values) => {
            const cashier =
              roles.data?.find((role: any) => role.id === values.roleId)
                ?.name === "seller";
            return [
              {
                key: "roleId",
                label: ot("Rol"),
                type: "select",
                required: true,
                resetFieldsOnChange: ["password"],
                options: roles.data?.map((r: any) => ({
                  label: r.name,
                  value: r.id,
                })),
              },
              { key: "name", label: ot("Nombre"), required: true },
              {
                key: "username",
                label: ot("Usuario para entrar"),
                required: true,
              },
              {
                key: "password",
                label: cashier
                  ? "Contraseña temporal (6 números)"
                  : "Contraseña temporal (12+; mayúscula, minúscula, número y símbolo)",
                type: "password",
                required: true,
                inputMode: cashier ? "numeric" : "text",
                minLength: cashier ? 6 : 12,
                maxLength: cashier ? 6 : 128,
                pattern: cashier ? "[0-9]{6}" : undefined,
                title: cashier ? "Escribe exactamente 6 números." : undefined,
                help: cashier
                  ? "Usa 6 números no triviales; la cajera deberá cambiarla al entrar."
                  : "La persona deberá cambiarla al entrar.",
              },
              {
                key: "pin",
                label: ot("PIN de 6 dígitos"),
                type: "password",
                required: true,
              },
            ];
          }}
          onClose={() => setNewUser(false)}
          onSubmit={(data) => post("/users", data)}
        />
      )}
      {userEdit && (
        <FormModal english={en}
          title={"Editar usuario · " + userEdit.name}
          fields={[
            { key: "name", label: ot("Nombre"), required: true },
            {
              key: "username",
              label: ot("Usuario para entrar"),
              required: true,
            },
            {
              key: "pin",
              label: "PIN de caja nuevo, 6 dígitos (opcional)",
              type: "password",
              help: "El PIN autoriza en caja y cambia de usuario; no es la contraseña para entrar (esa se cambia con «Restablecer contraseña»). Déjalo vacío para conservar el PIN actual. Los PIN antiguos de 4 o 5 dígitos siguen sirviendo, pero conviene cambiarlos.",
            },
          ]}
          initial={{ name: userEdit.name, username: userEdit.username || "" }}
          onClose={() => setUserEdit(null)}
          onSubmit={({ pin, ...data }) =>
            mutate(
              "/users/" + userEdit.id,
              pin ? { ...data, pin } : data,
              "PATCH",
            )
          }
        />
      )}
      {passwordReset && (
        <ResetPassword
          target={passwordReset}
          onClose={() => setPasswordReset(null)}
        />
      )}
      {roleEdit && (
        <FormModal english={en}
          title={"Permisos · " + roleEdit.name}
          fields={[
            {
              key: "permissions",
              label: ot("Permisos separados por coma"),
              type: "textarea",
              initial: roleEdit.permissions.join(", "),
              required: true,
              help: "Ejemplos: catalog:read, sale:write, profit:read. * da acceso completo.",
            },
          ]}
          onClose={() => setRoleEdit(null)}
          onSubmit={(data) =>
            mutate(
              "/roles/" + roleEdit.id,
              {
                permissions: data.permissions
                  .split(",")
                  .map((p: string) => p.trim())
                  .filter(Boolean),
              },
              "PUT",
            )
          }
        />
      )}
    </PremiumWorkspace>
  );
}

export function StyleGuide() {
  const [modal, setModal] = useState(false);
  return (
    <>
      <Heading
        title="La energía de Norexos"
        caption="Un sistema visual para que cada interacción se sienta familiar."
      />
      <div className="panel style-guide">
        <h2>Colores que mueven</h2>
        <div className="swatch-grid">
          {[
            ["Obsidiana (fondo oscuro)", "#05050A"],
            ["Superficie zafiro", "#0D0F18"],
            ["Acción (violeta)", "#7C3AED"],
            ["Lugar actual (violeta)", "#8B5CF6"],
            ["Estado y foco (esmeralda)", "#43E3B1"],
            ["Aviso", "#FBBF24"],
            ["Peligro", "#FF8FA3"],
          ].map(([label, color]) => (
            <div key={label}>
              <div style={{ background: color }} />
              <strong>{label}</strong>
              <small>{color}</small>
            </div>
          ))}
        </div>
        <h2>Tipografía</h2>
        <h1>Tu negocio, en movimiento.</h1>
        <p>
          Inter y Plus Jakarta Sans · números tabulares · 12–16 px de radio ·
          controles táctiles de 44 px.
        </p>
        <h2>Botones</h2>
        <div className="style-row">
          {(
            ["primary", "secondary", "success", "danger", "ghost"] as const
          ).map((v) => (
            <Button key={v} variant={v} onClick={() => toast("Botón " + v)}>
              {v}
            </Button>
          ))}
          <Button disabled>Desactivado</Button>
        </div>
        <h2>Estados y etiquetas</h2>
        <div className="style-row">
          {["violet", "pink", "success", "warning", "danger", "neutral"].map(
            (v) => (
              <Badge key={v} tone={v}>
                {v}
              </Badge>
            ),
          )}
        </div>
        <h2>Avisos</h2>
        <div className="style-stack">
          <p className="notice success" role="status">
            <strong>Guardado.</strong> Los cambios ya están en el sistema.
          </p>
          <p className="notice warning" role="status">
            <strong>Revisa el conteo.</strong> Hay 3 productos sin contar hoy.
          </p>
          <p className="notice danger" role="alert">
            <strong>No se guardó.</strong> Revisa tu internet e inténtalo otra vez.
          </p>
          <p className="notice info">
            <strong>Dato.</strong> El margen se calcula sobre el precio.
          </p>
        </div>
        <h2>Cargando</h2>
        <div className="style-stack" aria-hidden="true">
          <span className="skeleton" style={{ width: "60%" }} />
          <span className="skeleton" style={{ width: "40%" }} />
        </div>
        <h2>Formularios y superficies</h2>
        <label className="field">
          <span>Nombre del producto</span>
          <input placeholder="Ej. Proteína Whey Chocolate" />
        </label>
        <div className="style-row">
          <Button onClick={() => setModal(true)}>
            Abrir diálogo accesible
          </Button>
          <Button
            variant="secondary"
            onClick={() => toast("Cambios guardados.")}
          >
            Mostrar aviso
          </Button>
        </div>
        <Empty
          title="Un espacio para algo nuevo"
          description="Los estados vacíos siempre ofrecen un siguiente paso."
          action={
            <Button onClick={() => toast("Ejemplo de acción")}>Comenzar</Button>
          }
        />
      </div>
      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title="Diálogo Norexos"
      >
        <p>Navega con Tab. Esc cierra. El foco regresa al control de origen.</p>
        <Button onClick={() => setModal(false)}>Entendido</Button>
      </Modal>
    </>
  );
}
