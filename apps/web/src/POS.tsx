import { posStockLabel } from "./posStockLabel";
import "./fusion-caja-higgsfield.css";
import { CajaVisualPreferences } from "./CajaVisualPreferences";
import { t, useLanguage } from "./inicioLanguage";
import {
  isLargeForeignConfirmationError,
  largeForeignRetryInput,
} from "./largeForeignConfirmation";
import { refreshAfterSale } from "./postSaleRefresh";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { EmptyIllustration } from "./EmptyIllustration";
import { DEFAULT_COURIER, PRODUCT_MODE } from "./productTenancy";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  UserRound,
  CreditCard,
  Banknote,
  Landmark,
  Pause,
  ChevronRight,
  Check,
  Printer,
  Send,
  Mail,
  ArrowLeft,
  X,
  FileText,
  Camera,
  Truck,
  ShoppingCart,
  Volume2,
  VolumeX,
  MessageCircleQuestion,
  Mic,
} from "lucide-react";
import { Button, Badge, Modal, Empty } from "@fitstore/ui";
import {
  can,
  formatMoney,
  lineTotals,
  money,
  d,
  paymentTotals,
  usdToDop,
  receivableNeedsApproval,
  receivableApprovalReason,
  receivableApprovalMessage,
  margin,
  courierCharge,
  isService,
  searchHits,
  isWalkInCustomer,
} from "@fitstore/shared";
import type { SaleInput } from "@fitstore/shared";
// Lo que se puede vender: un servicio no tiene existencia que lo limite.
const available = (stock: unknown, product: any) =>
  isService(product) ? Infinity : Number(stock);
import {
  useStore,
  api,
  ANSWER_TIMEOUT,
  post,
  loadCatalog,
  localDB,
  download,
  cachedApi,
  discountLocalStock,
  isNetworkError,
  refreshCart,
  requireLocalLicenseWrite,
  type CartItem,
  type Product,
  type Variant,
} from "./api";
import {
  CustomerPrivacyNotice,
  QueryState,
  attrLabel,
  categoryImage,
  matchesWords,
  persistentError,
  clearPersistentErrors,
  toastWithAction,
  searchWords,
  toast,
} from "./helpers";
import { productSearchText } from "./catalogChecks";
import { QuickQuestions } from "./QuickQuestions";
import {
  discardCartDraft,
  rememberAttempt,
  restoredAttempt,
} from "./cartDraft";
import { pickOnEnter, startsWithWords } from "./customerSearch";
import { scanBeep, scanSoundEnabled, setScanSoundEnabled } from "./scanSound";
import {
  InvoicePrint,
  METHOD_LABEL,
  NON_FISCAL_LEGEND,
  PrintSheet,
  printSoon,
} from "./Prints";
import {
  cashDrawerRequired,
  isNativeDesktop,
  nativeOpenDrawer,
} from "./desktopPrinter";
import {
  announcePriceChanges,
  CashElsewhere,
  cashOnOtherDevice,
  priceChanges,
} from "./realtime";
import { offlineSaleAction } from "./offlinePolicy";
import { customerPrivateDisplay, seesCustomerPii } from "./customer-display";
import { blockPosShortcutWithModal } from "./posKeyboard";
import {
  WholesaleNotice,
  WholesaleToggle,
  useWholesale,
  wholesaleField,
} from "./Incentives";

export function discountFor(
  promo: any,
  variant: Variant,
  product: Product,
  qty: number,
) {
  const scope = promo.scope;
  if (
    (scope.variantId && scope.variantId !== variant.id) ||
    (scope.productId && scope.productId !== product.id) ||
    (scope.categoryId && scope.categoryId !== product.categoryId) ||
    (scope.brand && scope.brand !== product.brand)
  )
    return 0;
  if (promo.type === "percent") return Number(promo.value);
  if (promo.type === "amount")
    return Math.min(100, (Number(promo.value) / Number(variant.price)) * 100);
  if (promo.type === "special_price")
    return Math.max(0, (1 - Number(promo.value) / Number(variant.price)) * 100);
  if (promo.type === "nxm")
    return (
      ((Math.floor(qty / (scope.buy || 2)) *
        ((scope.buy || 2) - (scope.pay || 1))) /
        qty) *
      100
    );
  if (promo.type === "second_half")
    return ((Math.floor(qty / 2) * 0.5) / qty) * 100;
  return 0;
}
// Descuento manual efectivo de una línea (la línea combinada con el global).
// Se limita a 0-100 %: un valor fuera de rango (de una venta en espera o de
// una versión anterior) nunca deja un total negativo en pantalla (R9-caja-8).
const manualDiscount = (i: CartItem, globalDiscount: number) => {
  const line = Math.min(
    100,
    Math.max(
      0,
      i.discountPercent,
      ((i.discountAmount ?? 0) /
        Math.max(0.01, i.qty * Number(i.variant.price))) *
        100,
    ),
  );
  const global = Math.min(100, Math.max(0, globalDiscount));
  return 100 - ((100 - line) * (100 - global)) / 100;
};
// Nombre de la línea en el ticket: producto y variante, salvo «Única».
const lineName = (i: CartItem) => {
  const label = attrLabel(i.variant.attributes || {});
  return label === "Única" ? i.product.name : i.product.name + " · " + label;
};
const lineGross = (i: CartItem, qty = i.qty) =>
  money(d(qty).times(Number(i.variant.price)));
// Parece un código: un solo bloque de dígitos (con «-» o «.», como 1600) o
// un solo bloque con 5 dígitos o más (barras o IDs como «e2e-16000»). Los
// modelos y tonos del nombre («a40», «275n», «m158») y las palabras
// («iso100», «tribulus 1400») son búsquedas: Enter agrega el único
// resultado (R9-caja-1).
const looksLikeCode = (text: string) => {
  const t = text.trim();
  return (
    !/\s/.test(t) &&
    (/^[\d.-]*\d[\d.-]*$/.test(t) || (t.match(/\d/g)?.length ?? 0) >= 5)
  );
};
// Campos de descuento de la caja y separación máxima entre teclas de un
// lector (una persona tarda bastante más entre una tecla y otra).
const DISCOUNT_FIELDS = ".line-discount input, #global-discount";
const SCAN_GAP_MS = 50;
const WALK_IN_DEBT =
  "«Consumidor final» no puede quedar debiendo: cierra esta ventana, pulsa «Selecciona el cliente» (o F4) y elige o crea al cliente real.";
// Un elemento donde se escribe: ahí el teclado no se desvía al buscador.
const isEditable = (el: Element | null) =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLElement && el.isContentEditable);
export function POS({ go }: { go: (page: string) => void }) {
  const language = useLanguage();
  const {
    cart,
    add,
    updateQty,
    clearCart,
    setCart,
    user,
    online,
    globalDiscount,
    setDiscount,
    customerId,
    setCustomer,
  } = useStore();
  const [q, setQ] = useState(""),
    [category, setCategory] = useState("all"),
    [choosing, setChoosing] = useState<Product | null>(null),
    [checkout, setCheckout] = useState(false),
    [held, setHeld] = useState(false),
    [questions, setQuestions] = useState(false),
    [clientPicker, setClientPicker] = useState(false),
    [creatingClient, setCreatingClient] = useState(false),
    [clientBusy, setClientBusy] = useState(false),
    [clientError, setClientError] = useState(""),
    [clientDraft, setClientDraft] = useState({
      name: "",
      phone: "",
      email: "",
      legalId: "",
    }),
    [camera, setCamera] = useState(false),
    [listening, setListening] = useState(false),
    // 05-M2: el aviso «elige el cliente» va dentro de la ventana del cliente;
    // como aviso flotante tapaba su título.
    [pickerHint, setPickerHint] = useState(""),
    [clientQuery, setClientQuery] = useState(""),
    [sound, setSound] = useState(scanSoundEnabled),
    // 05-A5: la última línea agregada se trae a la vista dentro del carrito y
    // se resalta un instante (n alterna la animación para repetirla).
    [lastAdded, setLastAdded] = useState<{ id: string; n: number } | null>(
      null,
    );
  const search = useRef<HTMLInputElement>(null);
  const cartList = useRef<HTMLDivElement>(null);
  const recognition = useRef<any>(null);
  // 05-N1: el error de un escaneo se quita al abrir cualquier ventana, al
  // teclear en el buscador y al salir de la caja.
  const windowOpen =
    !!choosing || checkout || held || clientPicker || creatingClient || camera;
  useEffect(() => {
    if (windowOpen) clearPersistentErrors();
  }, [windowOpen]);
  useEffect(() => {
    if (q) clearPersistentErrors();
  }, [q]);
  useEffect(() => clearPersistentErrors, []);
  // La ventana de variantes se abrió con Enter desde el buscador: al elegir,
  // el buscador queda vacío como tras un escaneo (R9-caja-6).
  const clearOnChoose = useRef(false);
  // Teclas seguidas en un campo de descuento, por si son de un lector, y
  // cuántas de esas ráfagas se pasaron al buscador (R9-caja-3/8).
  const burst = useRef<{
    field: Element;
    chars: string;
    last: number;
    cart: CartItem[];
    globalDiscount: number;
  } | null>(null);
  const scans = useRef(0);
  // Aviso de un descuento fuera de límite. Espera un instante: si era el
  // comienzo de un escaneo, no se muestra (R9-caja-3/8).
  const limitWarning = (message: string) => {
    const seen = scans.current;
    setTimeout(() => {
      if (scans.current === seen) toast(message, true);
    }, 150);
  };
  const client = useQueryClient();
  // Lo que la caja necesita para vender sale de la copia local si no hay
  // conexión o el servidor no responde. offlineFirst: sin red, React Query
  // pausaba las consultas y tras una venta seguía el stock viejo
  // (R9-offline-1/2).
  const products = useQuery({
    queryKey: ["catalog"],
    queryFn: loadCatalog,
    networkMode: "offlineFirst",
  });
  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => cachedApi<any[]>("/categories", "categories"),
    networkMode: "offlineFirst",
  });
  const customers = useQuery({
    queryKey: ["customers"],
    queryFn: () => cachedApi<any[]>("/customers", "customers:" + user!.id),
    networkMode: "offlineFirst",
  });
  const sessions = useQuery({
    queryKey: ["cash-sessions"],
    queryFn: () => cachedApi<any[]>("/cash-sessions", "cash:" + user!.id),
    networkMode: "offlineFirst",
  });
  const promos = useQuery({
    queryKey: ["promotions"],
    queryFn: () => cachedApi<any[]>("/promotions", "promotions"),
    networkMode: "offlineFirst",
  });
  const activePromos = (promos.data || []).filter(
    (p: any) =>
      p.active &&
      new Date(p.startsAt) <= new Date() &&
      new Date(p.endsAt) >= new Date(),
  );
  const session = sessions.data?.find(
    (s: any) => !s.closedAt && s.userId === user!.id,
  );
  const elsewhere = cashOnOtherDevice(session);
  const config = useQuery({
    queryKey: ["settings", user!.branchId],
    queryFn: () => cachedApi<any>("/settings", "settings:" + user!.branchId),
    networkMode: "offlineFirst",
  });
  // Lo que la caja usa queda guardado en este equipo aunque lo haya leído
  // otra pantalla (Caja, Clientes…): al recargar sin conexión se sigue
  // vendiendo con la caja abierta (R9-offline-1).
  useEffect(() => {
    for (const [key, data] of [
      ["categories", categories.data],
      ["customers:" + user!.id, customers.data],
      ["cash:" + user!.id, sessions.data],
      ["promotions", promos.data],
      ["settings:" + user!.branchId, config.data],
    ])
      if (data !== undefined)
        void localDB.cache.put({ key, data }).catch(() => {});
  }, [
    categories.data,
    customers.data,
    sessions.data,
    promos.data,
    config.data,
    user!.branchId,
  ]);
  // El carrito usa los precios del catálogo vigente: si otro equipo cambió
  // un precio, la línea se actualiza y se avisa antes de cobrar
  // (R9-offline-3).
  useEffect(() => {
    if (products.data) announcePriceChanges(refreshCart(products.data));
  }, [products.data]);
  const totals = cart.map((i) =>
    lineTotals(
      i.qty,
      Number(i.variant.price),
      Math.max(
        manualDiscount(i, globalDiscount),
        ...activePromos.map((p: any) =>
          discountFor(p, i.variant, i.product, i.qty),
        ),
      ),
      Number(i.product.taxRate),
      config.data?.taxIncluded !== false,
    ),
  );
  const units = cart.reduce((a, i) => a + i.qty, 0);
  // Sólo con la ventana abierta y memorizado: la caja se vuelve a dibujar
  // con cada tecla y el lector necesita teclas seguidas (SCAN_GAP_MS).
  const pickable = useMemo(() => {
    if (!clientPicker) return [];
    const clientWords = searchWords(clientQuery);
    const finalConsumer = (c: any) =>
      Number(/^consumidor final$/i.test(String(c.name).trim()));
    return (customers.data ?? [])
      .filter(
        (c: any) =>
          !clientWords.length ||
          matchesWords(
            [c.name, c.phone, c.legalId, c.email].filter(Boolean).join(" "),
            clientWords,
          ),
      )
      .sort(
        (a: any, b: any) =>
          finalConsumer(b) - finalConsumer(a) ||
          // 05-N5: primero los que empiezan por lo escrito.
          Number(startsWithWords(String(b.name), clientQuery)) -
            Number(startsWithWords(String(a.name), clientQuery)),
      );
  }, [customers.data, clientQuery, clientPicker]);
  const total = money(totals.reduce((a, i) => a.plus(i.total), d(0))),
    subtotal = money(totals.reduce((a, i) => a.plus(i.subtotal), d(0))),
    tax = money(totals.reduce((a, i) => a.plus(i.tax), d(0))),
    discount = money(totals.reduce((a, i) => a.plus(i.discount), d(0)));
  // "added" o "negative" si el artículo entró al carrito; false si no.
  const choose = (
    variant: Variant,
    product: Product,
  ): "added" | "negative" | false => {
    // El carrito del momento, no el de este render: los escaneos en cola
    // (A4) se procesan seguidos en el mismo efecto.
    const existing = useStore
      .getState()
      .cart.find((i) => i.variant.id === variant.id);
    if (
      (existing?.qty || 0) + 1 > available(variant.stock, product) &&
      !(config.data?.allowNegativeStock && !product.category.requiresLot)
    ) {
      say(
        "No hay suficiente stock de " +
          product.name +
          " (quedan " +
          Number(variant.stock) +
          ").",
        true,
      );
      return false;
    }
    add(variant, product);
    setChoosing(null);
    clearPersistentErrors();
    setLastAdded((last) => ({ id: variant.id, n: (last?.n ?? 0) + 1 }));
    if ((existing?.qty || 0) + 1 > available(variant.stock, product)) {
      say(
        "Advertencia: " + product.name + " quedará con stock negativo.",
        true,
      );
      return "negative";
    }
    return "added";
  };
  const addRef = useRef<(product: Product) => void>(() => {});
  const onAddProduct = useCallback(
    (product: Product) => addRef.current(product),
    [],
  );
  const addProduct = (product: Product) => {
    clearOnChoose.current = false;
    return product.variants.length === 1
      ? choose(product.variants[0], product)
      : setChoosing(product);
  };
  addRef.current = addProduct;
  // Línea del carrito con descuentos dentro de rango (R9-caja-8).
  const setLine = (id: string, change: Partial<CartItem>) =>
    setCart(
      cart.map((item) =>
        item.variant.id === id ? { ...item, ...change } : item,
      ),
    );
  const changeQty = (i: CartItem, qty: number) => {
    // Al bajar la cantidad, el descuento por monto se ajusta al nuevo
    // importe de la línea en vez de dejar el total negativo (R9-caja-8).
    if (qty > 0 && (i.discountAmount ?? 0) > lineGross(i, qty)) {
      setLine(i.variant.id, { qty, discountAmount: lineGross(i, qty) });
      toast(
        "El descuento por monto de " +
          i.product.name +
          " bajó a " +
          formatMoney(lineGross(i, qty)) +
          ", el importe de la línea.",
        true,
      );
    } else updateQty(i.variant.id, qty);
  };
  // true si la venta quedó guardada (también la usa «Ventas en espera» para
  // guardar el carrito actual antes de recuperar otra).
  const saveHeld = async (type = "held") => {
    // El estado se lee al momento: el atajo F8 no usa el cliente de antes de
    // F4 (R9-caja-7).
    const state = useStore.getState();
    if (!state.cart.length) return false;
    try {
      if (!state.online)
        throw new Error("Conéctate para guardar una venta en espera.");
      await post("/quotes", {
        type,
        customerId: state.customerId,
        // La venta en espera conserva todos sus descuentos (R9-caja-4).
        globalDiscount: state.globalDiscount,
        ...wholesaleField(),
        items: state.cart.map((i) => ({
          variantId: i.variant.id,
          qty: i.qty,
          discountPercent: i.discountPercent,
          discountAmount: i.discountAmount,
          name: lineName(i).slice(0, 300),
        })),
      });
      clearCart();
      await client.invalidateQueries({ queryKey: ["quotes"] });
      toast(
        type === "held" ? "Venta guardada en espera." : "Cotización guardada.",
      );
      return true;
    } catch (e: any) {
      toast(e.message, true);
      return false;
    }
  };
  // 05-M7: «Limpiar» vacía al instante, pero durante 8 s se puede deshacer:
  // un toque por error ya no borra una venta grande.
  const clearWithUndo = () => {
    const before = useStore.getState();
    const saved = {
      cart: before.cart,
      customerId: before.customerId,
      globalDiscount: before.globalDiscount,
    };
    const wholesale = useWholesale.getState().on;
    const count = saved.cart.reduce((a, i) => a + i.qty, 0);
    clearCart();
    toastWithAction(
      count === 1
        ? "Carrito vaciado (1 artículo)."
        : "Carrito vaciado (" + count + " artículos).",
      "Deshacer",
      () => {
        if (useStore.getState().cart.length) return;
        useStore.setState(saved);
        if (wholesale) useWholesale.getState().set(true);
      },
    );
  };
  // C1: si «Cobrar» abrió el selector de cliente, al elegirlo sigue al cobro.
  const resumeCharge = useRef(false);
  const charge = () => {
    // 05-N1: un error de escaneo no se queda sobre la ventana de cobro.
    clearPersistentErrors();
    if (!cart.length) return;
    // Producto: con «Pedir cliente» apagado se vende a «Consumidor final».
    const walkIn =
      config.data?.requireCustomer === false
        ? (customers.data ?? []).find((c: any) => isWalkInCustomer(c.name))
        : undefined;
    if (!customerId && walkIn) setCustomer(walkIn.id);
    // Si la lista aún no trae «Consumidor final», la API lo pone sola.
    else if (!customerId && config.data?.requireCustomer !== false) {
      resumeCharge.current = true;
      setPickerHint("Selecciona o crea el cliente antes de cobrar.");
      setClientPicker(true);
      return;
    }
    if (!session) {
      toast("Abre tu caja antes de cobrar.", true);
      return;
    }
    if (elsewhere) {
      toast(
        "Tu caja está abierta en «" +
          (session.registerName ?? "otro equipo") +
          "». Trasládala a este equipo para cobrar.",
        true,
      );
      return;
    }
    setCheckout(true);
  };
  useEffect(() => {
    if (!resumeCharge.current || clientPicker) return;
    resumeCharge.current = false;
    if (customerId) charge();
  }, [clientPicker, customerId]);
  useEffect(() => {
    const box = cartList.current;
    const row = lastAdded
      ? box?.querySelector<HTMLElement>(
          `[data-variant="${CSS.escape(lastAdded.id)}"]`,
        )
      : null;
    if (!box || !row) return;
    // Sólo se desplaza la lista del carrito: en el celular la página no salta
    // del catálogo al carrito con cada escaneo.
    const top = row.offsetTop,
      bottom = top + row.offsetHeight;
    if (bottom > box.scrollTop + box.clientHeight)
      box.scrollTop = bottom - box.clientHeight;
    else if (top < box.scrollTop) box.scrollTop = top;
  }, [lastAdded]);
  const showCart = () => {
    const panel = document.getElementById("pos-cart");
    panel?.scrollIntoView({ block: "start" });
    panel?.focus({ preventScroll: true });
  };
  // El atajo usa siempre la versión de este render: con el efecto atado a
  // [cart, session, online], F8 guardaba el cliente anterior (R9-caja-7).
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (blockPosShortcutWithModal(e, document)) return;
    if (e.key === "F2") {
      e.preventDefault();
      search.current?.focus();
    }
    if (e.key === "F4") {
      e.preventDefault();
      setPickerHint("");
      setClientPicker(true);
    }
    if (e.key === "F8") {
      e.preventDefault();
      saveHeld();
    }
    if (e.key === "F12") {
      e.preventDefault();
      charge();
    }
    const printable =
      e.key.length === 1 &&
      e.key !== " " &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey;
    // Con el foco en un descuento, los dígitos de un escaneo se tomaban como
    // descuento (101 %, 1001 %…) y el producto no entraba (R9-caja-3/8). Un
    // lector envía las teclas casi juntas; una persona, no. Tres teclas
    // seguidas a menos de SCAN_GAP_MS son un escaneo: los descuentos vuelven
    // a su valor de antes y el código sigue en el buscador, donde su Enter
    // agrega el producto. Una tecla sostenida (repetición) no cuenta.
    const field = document.activeElement;
    if (
      printable &&
      !e.repeat &&
      field instanceof HTMLInputElement &&
      field.matches(DISCOUNT_FIELDS) &&
      search.current
    ) {
      const b = burst.current;
      if (!b || b.field !== field || e.timeStamp - b.last >= SCAN_GAP_MS) {
        const { cart, globalDiscount } = useStore.getState();
        burst.current = {
          field,
          chars: e.key,
          last: e.timeStamp,
          cart,
          globalDiscount,
        };
        return;
      }
      b.chars += e.key;
      b.last = e.timeStamp;
      if (b.chars.length < 3) return;
      e.preventDefault();
      burst.current = null;
      scans.current++;
      const before = new Map(b.cart.map((i) => [i.variant.id, i]));
      flushSync(() => {
        setCart(
          useStore.getState().cart.map((item) => {
            const old = before.get(item.variant.id);
            return old
              ? {
                  ...item,
                  discountPercent: old.discountPercent,
                  discountAmount: old.discountAmount,
                }
              : item;
          }),
        );
        setDiscount(b.globalDiscount);
        setQ(b.chars);
      });
      search.current.focus();
      search.current.setSelectionRange(b.chars.length, b.chars.length);
      return;
    }
    // El lector escribe como un teclado. Si el foco quedó en una tarjeta, en
    // un botón +/− o en ninguna parte (tras cerrar una ventana o «Nueva
    // venta»), los dígitos se perdían y el Enter volvía a pulsar el botón:
    // se agregaba otra unidad del producto anterior (R9-caja-3, R9-caja-6).
    // Lo que se escribe fuera de un campo va al buscador y reemplaza la
    // búsqueda anterior. Con una ventana abierta no se toca nada.
    if (
      printable &&
      search.current &&
      !isEditable(document.activeElement) &&
      !document.querySelector('[role="dialog"]')
    ) {
      search.current.focus();
      search.current.select();
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  // Búsqueda por palabras sueltas, sin acentos, apóstrofos ni orden:
  // "iso100 vanilla 5lb" encuentra "ISO100 Hydrolyzed - Dymatize - Gourmet
  // Vanilla / 5 lb" y "loreal" encuentra "L'Oréal".
  const searchText = (p: Product) => productSearchText(p);
  const inCategory = (products.data ?? []).filter(
    (p) => category === "all" || p.categoryId === category,
  );
  // Lo que muestra la lista para un texto. Es una función del texto (y no
  // del buscador) para procesar con el mismo criterio un Enter que quedó en
  // cola mientras cargaba el catálogo (A4).
  const findProducts = (text: string) => {
    const words = searchWords(text);
    const exactMatches = inCategory.filter(
      (p) => !words.length || matchesWords(searchText(p), words),
    );
    // Ninguno tiene todas las palabras ("proteina whey" frente a nombres en
    // inglés): se muestran los que tienen más de ellas, como sugerencia.
    const approximate = !exactMatches.length && words.length > 1;
    // Dueña (22-oct): de los parecidos, sólo los que tienen más palabras en
    // común («cinturilla tipo chaleco m» → los M de cinturilla y de chaleco,
    // no todas las tallas).
    const scored = approximate
      ? inCategory.map((p) => ({ p, hits: searchHits(searchText(p), text) }))
      : [];
    const best = Math.max(0, ...scored.map((x) => x.hits));
    const filtered = approximate
      ? best > 0
        ? scored.filter((x) => x.hits === best).map((x) => x.p)
        : []
      : exactMatches;
    return { filtered, approximate };
  };
  // Memorizado: escribir un descuento o escanear no vuelve a calcular ni a
  // dibujar las tarjetas del catálogo (el lector necesita teclas seguidas).
  const { filtered, approximate } = useMemo(
    () => findProducts(q),
    [products.data, category, q],
  );
  // Con cientos de productos se dibujan 120 tarjetas; la búsqueda llega al resto.
  const MAX_CARDS = 120;
  const visible = useMemo(() => filtered.slice(0, MAX_CARDS), [filtered]);
  // Código exacto: primero el código de barras y, si ninguno coincide, el
  // código del producto (el ID del inventario, por ejemplo 1216). Así se cobra
  // escribiendo el número + Enter, sin depender del orden del catálogo.
  const byCode = (code: string) => {
    const c = code.trim().toLowerCase();
    if (!c) return undefined;
    // Sin distinguir mayúsculas (R8-01). Si el código es de más de un
    // producto, no se elige ninguno en silencio.
    const hits = (products.data ?? []).flatMap((p) =>
      p.variants
        .filter(
          (v) => v.barcode.toLowerCase() === c || v.sku.toLowerCase() === c,
        )
        .map((v) => ({ product: p, variant: v })),
    );
    // Se cuentan variantes distintas: si el catálogo trajo dos veces la
    // misma, no es un código repetido (R9-offline-4).
    const distinct = new Set(hits.map((h) => h.variant.id)).size;
    if (distinct > 1) return { ambiguous: distinct } as const;
    return hits[0];
  };
  // A4: escaneos y Enter hechos mientras el catálogo aún se descarga (al
  // entrar, al recargar o tras una actualización). Antes se guardaba uno solo
  // y el buscador no se vaciaba: el siguiente código se pegaba al anterior y
  // al llegar el catálogo no entraba ningún artículo. Ahora cada código va a
  // una cola, el buscador queda vacío para el siguiente y, al llegar el
  // catálogo, se procesan en orden. Si la descarga falla o queda en pausa
  // (sin conexión ni copia local) se dice qué códigos no entraron.
  const scanQueue = useRef<{ kind: "scan" | "enter"; text: string }[]>([]);
  const catalogLoading = () =>
    products.data === undefined &&
    products.isPending &&
    products.fetchStatus !== "paused";
  const queueWhileLoading = (kind: "scan" | "enter", text: string) => {
    scanQueue.current.push({ kind, text: text.trim() });
    setQ("");
    const waiting = scanQueue.current.length;
    toast(
      "Cargando el catálogo… " +
        (waiting === 1
          ? "1 código en espera"
          : waiting + " códigos en espera") +
        "; se agregarán al terminar.",
    );
  };
  // Avisos del escaneo. Mientras se procesa la cola se juntan para dar uno
  // solo al final; si no, cada aviso tapaba al anterior.
  const batch = useRef<{ message: string; error: boolean }[] | null>(null);
  // 05-M2: un error del escaneo queda a la vista hasta el siguiente escaneo
  // correcto, con un pitido grave; lo agregado da un pitido corto.
  const say = (message: string, error = false) => {
    if (batch.current) batch.current.push({ message, error });
    else if (error) {
      persistentError(message);
      scanBeep("error");
    } else toast(message);
  };
  const added = (name: string) => {
    if (batch.current)
      batch.current.push({ message: name + " agregado.", error: false });
    else {
      toast(name + " agregado.");
      scanBeep("ok");
    }
  };
  const scan = (code: string) => {
    if (catalogLoading()) return queueWhileLoading("scan", code);
    const found = byCode(code);
    if (found && "ambiguous" in found) {
      setQ(code);
      // Seleccionado, para que el siguiente escaneo lo reemplace en vez de
      // pegarse al código anterior (R9-caja-2).
      requestAnimationFrame(() => search.current?.select());
      say(
        "El código " +
          code.trim() +
          " es de " +
          found.ambiguous +
          " productos. Elige el producto en la lista y corrige el código en Productos.",
        true,
      );
      return;
    }
    const product = found?.product,
      variant = found?.variant;
    if (product && variant) {
      const result = choose(variant, product);
      if (result) {
        setQ("");
        // La advertencia de stock negativo ya está a la vista.
        if (result === "added") added(product.name);
      } else {
        // Sin stock: el código queda a la vista, pero seleccionado, para
        // que el siguiente escaneo lo reemplace en vez de sumarse.
        setQ(code);
        requestAnimationFrame(() => search.current?.select());
      }
    } else {
      setQ(code);
      requestAnimationFrame(() => search.current?.select());
      say("Código no encontrado: " + code.trim() + ".", true);
    }
  };
  // Enter en el buscador (teclado o lector) con el texto escrito.
  const enterText = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    if (catalogLoading()) return queueWhileLoading("enter", text);
    if (byCode(text)) return scan(text);
    const { filtered, approximate } = findProducts(text);
    const warn = (message: string) => {
      say(message, true);
      search.current?.select();
    };
    // Un código que no es de ningún producto activo (por ejemplo, el de uno
    // desactivado) no agrega otro que sólo lo contiene en el nombre o en las
    // barras: «1600» no es «Longjack … 1600 mg» (R9-caja-1). La lista queda
    // a la vista por si se quiere elegir a mano.
    if (looksLikeCode(text) || (!filtered.length && /^\S*\d\S*$/.test(text)))
      return warn("Código no encontrado: " + text + ".");
    if (filtered.length === 1 && !approximate) {
      const product = filtered[0];
      if (product.variants.length > 1) {
        clearOnChoose.current = true;
        setChoosing(product);
        return;
      }
      const result = choose(product.variants[0], product);
      if (result) {
        // Como al escanear: aviso y buscador vacío, para que el siguiente
        // escaneo no se pegue a las palabras (R9-caja-6).
        setQ("");
        if (result === "added") added(product.name);
      } else search.current?.select();
      return;
    }
    // Ningún producto o varios: no se agregó nada y se dice (R9-caja-6).
    warn(
      filtered.length
        ? "No se agregó nada: elige el producto en la lista."
        : "No se agregó nada: no hay productos con esas palabras.",
    );
  };
  const enter = () => enterText(q);
  // Búsqueda por voz: dicta el nombre del producto y queda escrito en el
  // buscador, con las mismas sugerencias por palabras sueltas de siempre
  // (el micrófono solo llena el cuadro; no agrega nada solo). Botón oculto
  // si el navegador no tiene reconocimiento de voz (Web Speech API).
  const voiceSearchSupported =
    typeof window !== "undefined" &&
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  const startVoiceSearch = () => {
    // recognition.current, no el estado listening: listening se pone en
    // true dentro de onstart (asíncrono), así que un doble clic rápido
    // (pantalla táctil) lo vería en false dos veces y arrancaría dos
    // reconocimientos a la vez, dejando el micrófono abierto sin que nadie
    // lo pueda apagar. recognition.current se asigna de una vez, antes de
    // iniciar, así que ya corta el segundo clic.
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const Recognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!Recognition) return;
    const r = new Recognition();
    recognition.current = r;
    r.lang = "es-DO";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onstart = () => setListening(true);
    r.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    r.onerror = (e: any) => {
      // "aborted": el propio botón lo detuvo (clic de apagar); no es un
      // error, no avisar nada. "not-allowed"/"service-not-allowed": sin
      // permiso de micrófono, distinto de "no te entendí" (nunca escuchó).
      if (e?.error === "aborted") return;
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        say(
          "Sin permiso de micrófono: dalo en el navegador e intenta otra vez.",
          true,
        );
        return;
      }
      say("No se entendió, intenta de nuevo o escribe el nombre.", true);
    };
    r.onresult = (e: any) => {
      const text = e.results?.[0]?.[0]?.transcript as string | undefined;
      if (text) {
        setQ(text);
        requestAnimationFrame(() => search.current?.focus());
      }
    };
    r.start();
  };
  useEffect(() => () => recognition.current?.stop(), []);
  // Cuando termina la descarga se procesa la cola, en orden.
  // useLayoutEffect: corre antes de que el navegador entregue otra tecla, así
  // un Enter justo al llegar el catálogo no agrega el producto dos veces.
  const waitingCatalog = catalogLoading();
  useLayoutEffect(() => {
    if (waitingCatalog || !scanQueue.current.length) return;
    const queued = scanQueue.current;
    scanQueue.current = [];
    if (products.data === undefined) {
      toast(
        "No se pudo cargar el catálogo: no se agregó " +
          queued.map((item) => item.text).join(", ") +
          ". Vuelve a escanear cuando aparezcan los productos.",
        true,
      );
      return;
    }
    batch.current = [];
    try {
      for (const item of queued)
        if (item.kind === "scan") scan(item.text);
        else enterText(item.text);
    } finally {
      const notices = batch.current ?? [];
      batch.current = null;
      const errors = notices.filter((n) => n.error);
      if (errors.length) {
        persistentError(errors.map((n) => n.message).join(" "));
        scanBeep("error");
      } else if (notices.length) {
        toast(
          notices.length === 1
            ? notices[0].message
            : notices.length + " artículos escaneados agregados.",
        );
        scanBeep("ok");
      }
    }
  }, [waitingCatalog]);
  return (
    <div className="pos-layout fusion-caja-integrada" lang={language}>
      <CajaVisualPreferences language={language} />
      <section className="pos-catalog">
        <a className="pos-skip-to-cart" href="#pos-cart">
          {t("Ir al carrito y cobrar")}
        </a>
        <div className="pos-topbar">
          <h1>
            {t("Punto de venta")} <span className="title-dot" />
          </h1>
          <div className="pos-search">
            <Search size={20} aria-hidden="true" />
            <input
              ref={search}
              aria-label={t("Buscar productos")}
              placeholder={t("Código o nombre del producto")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                enter();
              }}
            />
            {voiceSearchSupported && (
              <button
                type="button"
                className={"pos-mic" + (listening ? " listening" : "")}
                aria-label={
                  listening ? "Escuchando…" : "Buscar por voz"
                }
                aria-pressed={listening}
                title={listening ? "Escuchando…" : "Buscar por voz"}
                onClick={startVoiceSearch}
              >
                <Mic size={18} />
              </button>
            )}
            <kbd>F2</kbd>
          </div>
          <div className="heading-actions">
            <Button
              variant="secondary"
              aria-label="Preguntas rápidas sin IA"
              onClick={() => setQuestions(true)}
            >
              <MessageCircleQuestion size={16} />
              {t("Preguntas")}
            </Button>
            <Button variant="secondary" onClick={() => setHeld(true)}>
              <Pause size={16} />
              {t("En espera")}
            </Button>
            <Button
              variant="secondary"
              aria-label="Pitido del lector"
              aria-pressed={sound}
              title={
                sound
                  ? "Pitido del lector: encendido"
                  : "Pitido del lector: apagado"
              }
              onClick={() => {
                setScanSoundEnabled(!sound);
                setSound(!sound);
              }}
            >
              {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </Button>
            <Button
              variant="secondary"
              onClick={() => setCamera(true)}
              aria-label="Escanear con cámara"
            >
              <Camera size={18} />
            </Button>
          </div>
        </div>
        <div className="category-tabs">
          <button
            onClick={() => setCategory("all")}
            className={category === "all" ? "active" : ""}
            aria-pressed={category === "all"}
          >
            {t("Todos los productos")}
          </button>
          {categories.data
            // Sólo categorías con productos a la venta: las vacías no estorban.
            ?.filter((c: any) =>
              (products.data ?? []).some((p) => p.categoryId === c.id),
            )
            .map((c: any) => (
              <button
                key={c.id}
                onClick={() => setCategory(c.id)}
                className={category === c.id ? "active" : ""}
                aria-pressed={category === c.id}
              >
                <i style={{ background: c.color }} />
                {c.name}
              </button>
            ))}
        </div>
        <div className="catalog-caption">
          <span role="status" aria-live="polite" aria-atomic="true">
            {approximate && filtered.length
              ? `Ninguno tiene todas esas palabras · ${filtered.length} parecidos`
              : filtered.length > MAX_CARDS
                ? `Mostrando ${MAX_CARDS} de ${filtered.length} · escribe para encontrar el resto`
                : filtered.length === 1
                  ? "1 producto encontrado"
                  : `${filtered.length} productos para descubrir`}
          </span>
          <span>
            <span className="live-dot" />
            Stock actualizado {online ? "en línea" : "localmente"}
          </span>
        </div>
        <QueryState query={products}>
          {filtered.length ? (
            <ProductGrid
              products={visible}
              allowNegativeStock={!!config.data?.allowNegativeStock}
              onAdd={onAddProduct}
            />
          ) : (
            <Empty
              title="No encontramos ese producto"
              description="Prueba con el código del producto o con menos palabras."
            />
          )}
        </QueryState>
      </section>
      <aside
        className="cart-panel"
        id="pos-cart"
        tabIndex={-1}
        aria-label="Carrito y cobro"
      >
        <div className="cart-heading">
          <div>
            <h2>{t("Venta actual")}</h2>
            <span>
              <span className="live-dot" />
              {!session
                ? t("Caja sin abrir")
                : elsewhere
                  ? t("Caja abierta en otro equipo")
                  : t("Caja abierta")}
            </span>
          </div>
          <Badge tone="violet">{units} {language === "en" ? (units === 1 ? "item" : "items") : (units === 1 ? "artículo" : "artículos")}</Badge>
        </div>
        <button
          className="customer-selector"
          onClick={() => {
            setPickerHint("");
            setClientPicker(true);
          }}
        >
          <span className="customer-avatar">
            <UserRound size={18} />
          </span>
          <div>
            <strong>
              {customers.data?.find((c: any) => c.id === customerId)?.name ||
                t("Selecciona el cliente")}
            </strong>
            <small>{t("Elegir cliente")} · F4</small>
          </div>
          <ChevronRight size={16} />
        </button>
        <WholesaleToggle />
        <div
          className="cart-items"
          ref={cartList}
          tabIndex={0}
          role="region"
          aria-label="Artículos del carrito"
        >
          {cart.length ? (
            cart.map((i, index) => (
              <div
                className={
                  "cart-item" +
                  (lastAdded?.id === i.variant.id
                    ? " just-added flash-" + (lastAdded.n % 2)
                    : "")
                }
                data-variant={i.variant.id}
                key={i.variant.id}
              >
                <img
                  src={
                    i.product.imageUrl ||
                    categoryImage(i.product.category?.name)
                  }
                  alt="" loading="lazy" decoding="async"
                />
                <div className="cart-item-detail">
                  <strong title={i.product.name}>{i.product.name}</strong>
                  <small title={attrLabel(i.variant.attributes)}>
                    {attrLabel(i.variant.attributes)}
                  </small>
                  <div className="cart-item-controls">
                    <div className="quantity-control">
                      <button
                        aria-label={"Reducir " + i.product.name}
                        onClick={() => changeQty(i, i.qty - 1)}
                      >
                        <Minus size={12} />
                      </button>
                      <span>{i.qty}</span>
                      <button
                        aria-label={"Aumentar " + i.product.name}
                        onClick={() => {
                          if (
                            i.qty < available(i.variant.stock, i.product) ||
                            (config.data?.allowNegativeStock &&
                              !i.product.category.requiresLot)
                          )
                            updateQty(i.variant.id, i.qty + 1);
                          else
                            toast(
                              `Stock insuficiente: de ${i.product.name} solo quedan ${available(i.variant.stock, i.product)}.`,
                              true,
                            );
                        }}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <label className="line-discount">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        aria-label={"Descuento de " + i.product.name}
                        value={i.discountPercent}
                        onChange={(e) => {
                          // Hasta 100 %. Un valor mayor no se aplica (queda
                          // el anterior y se avisa): llevarlo al 100 % dejaba
                          // la línea gratis sin que se notara (R9-caja-8).
                          const value = Math.max(
                            0,
                            Number(e.target.value) || 0,
                          );
                          if (value > 100)
                            return limitWarning(
                              "El descuento de una línea llega hasta el 100 %.",
                            );
                          setLine(i.variant.id, { discountPercent: value });
                        }}
                      />
                      %
                      {!can(user!.permissions, "sale:manage") && (
                        <small>
                          hasta {config.data?.sellerDiscountLimit ?? 10} % sin PIN
                        </small>
                      )}
                    </label>
                    <label className="line-discount">
                      <span>RD$</span>
                      <input
                        type="number"
                        min="0"
                        max={Number(i.variant.price) * i.qty}
                        step="0.01"
                        aria-label={"Descuento por monto de " + i.product.name}
                        value={i.discountAmount ?? 0}
                        onChange={(e) => {
                          // Hasta el importe de la línea; un valor mayor no
                          // se aplica y se avisa (R9-caja-8).
                          const value = Math.max(
                              0,
                              Number(e.target.value) || 0,
                            ),
                            max = lineGross(i);
                          if (value > max)
                            return limitWarning(
                              "El descuento no puede pasar del importe de la línea (" +
                                formatMoney(max) +
                                ").",
                            );
                          setLine(i.variant.id, { discountAmount: value });
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div className="cart-line-total">
                  <button
                    aria-label={"Quitar " + i.product.name}
                    onClick={() => updateQty(i.variant.id, 0)}
                  >
                    <X size={14} />
                  </button>
                  <strong>{formatMoney(totals[index].total)}</strong>
                </div>
              </div>
            ))
          ) : (
            <div className="cart-empty-state">
              <EmptyIllustration kind="carrito" />
              <strong>{t("Carrito vacío")}</strong>
              <span>{t("Escanea o busca un artículo")}</span>
            </div>
          )}
        </div>
        <div className="cart-summary">
          <div>
            <span>{t("Subtotal")}</span>
            <strong>{formatMoney(subtotal)}</strong>
          </div>
          <div>
            <label htmlFor="global-discount">{t("Descuento global")}</label>
            <span className="discount-input">
              <input
                id="global-discount"
                type="number"
                min="0"
                max="100"
                value={globalDiscount}
                onChange={(e) => {
                  // Como en las líneas: más de 100 % no se aplica (R9-caja-8).
                  const value = Math.max(0, Number(e.target.value) || 0);
                  if (value > 100)
                    return limitWarning(
                      "El descuento global llega hasta el 100 %.",
                    );
                  setDiscount(value);
                }}
              />
              % <small>−{formatMoney(discount)}</small>
            </span>
          </div>
          <div>
            <span>
              ITBIS {config.data?.taxIncluded !== false ? t("incluido") : ""}
            </span>
            <strong>{formatMoney(tax)}</strong>
          </div>
          <div className="cart-total" aria-live="polite">
            <span>{t("Total a cobrar")}</span>
            <strong>{formatMoney(total)}</strong>
          </div>
          {!session && (
            <button className="open-cash-link" onClick={() => go("cash")}>
              Abre tu caja para comenzar <ArrowLeft size={14} />
            </button>
          )}
          {elsewhere && <CashElsewhere session={session} compact />}
          <Button
            variant="success"
            className="charge-button"
            disabled={!cart.length}
            onClick={charge}
            aria-label={`Cobrar ${formatMoney(total)}`}
          >
            <CreditCard size={20} />
            <span>{t("Cobrar")}</span>
            <kbd>F12</kbd>
          </Button>
          <div className="cart-bottom-actions">
            <button disabled={!cart.length} onClick={() => saveHeld()}>
              <Pause size={14} />
              {t("En espera")}
            </button>
            <button disabled={!cart.length} onClick={() => saveHeld("quote")}>
              <FileText size={14} />
              {t("Cotizar")}
            </button>
            <button disabled={!cart.length} onClick={clearWithUndo}>
              <Trash2 size={14} />
              {t("Limpiar")}
            </button>
          </div>
          <small className="cart-security">
            {t("Cada venta se registra con tu usuario.")}
          </small>
        </div>
      </aside>
      {/* 05-A5: en el celular el carrito queda debajo del catálogo; la barra
          fija dice cuántos artículos hay y lleva al carrito o al cobro. */}
      <div className="pos-mobile-bar">
        <button
          type="button"
          className="pos-mobile-cart"
          onClick={showCart}
          aria-label={`${language === "en" ? "View cart" : "Ver carrito"} (${units} ${language === "en" ? (units === 1 ? "item" : "items") : (units === 1 ? "artículo" : "artículos")})`}
        >
          <ShoppingCart size={20} aria-hidden="true" />
          <span>{units}</span>
        </button>
        <Button
          variant="success"
          className="charge-button pos-mobile-charge"
          disabled={!cart.length}
          onClick={charge}
          aria-label={`Cobrar ${formatMoney(total)}`}
        >
          <CreditCard size={20} />
          {cart.length ? (
            <>
              <span>{t("Cobrar")} · {formatMoney(total)}</span>
              <kbd>F12</kbd>
            </>
          ) : (
            <span>{t("Carrito vacío · Busca un artículo")}</span>
          )}
        </Button>
      </div>
      <Modal
        open={!!choosing}
        onClose={() => setChoosing(null)}
        title={choosing?.name || "Seleccionar variante"}
      >
        <p>Elige la combinación para esta venta.</p>
        <div className="variant-grid">
          {choosing?.variants.map((v) => (
            <button
              className="variant-option"
              key={v.id}
              disabled={
                available(v.stock, choosing) <= 0 &&
                !(
                  config.data?.allowNegativeStock &&
                  !choosing.category.requiresLot
                )
              }
              onClick={() => {
                if (choose(v, choosing) && clearOnChoose.current) setQ("");
              }}
            >
              <strong>{attrLabel(v.attributes)}</strong>
              <span>{formatMoney(v.price)}</span>
              <Badge tone={Number(v.stock) > 5 ? "success" : "warning"}>
                {isService(choosing) ? "Servicio" : v.stock + " disponibles"}
              </Badge>
            </button>
          ))}
        </div>
      </Modal>
      <Modal
        open={clientPicker}
        onClose={() => setClientPicker(false)}
        title="¿Para quién es esta venta?"
      >
        {pickerHint && (
          <p className="form-error" role="alert">
            {pickerHint}
          </p>
        )}
        {creatingClient ? (
          <form
            className="form-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              setClientBusy(true);
              setClientError("");
              try {
                const created = await post("/customers", {
                  ...clientDraft,
                  notes: "",
                });
                client.setQueryData<any[]>(["customers"], (current = []) =>
                  [...current, created].sort((a, b) =>
                    a.name.localeCompare(b.name, "es"),
                  ),
                );
                setCustomer(created.id);
                setClientDraft({ name: "", phone: "", email: "", legalId: "" });
                setCreatingClient(false);
                setClientPicker(false);
                toast("Cliente guardado y seleccionado.");
              } catch (error: any) {
                setClientError(error.message);
              } finally {
                setClientBusy(false);
              }
            }}
          >
            <label className="field">
              <span>Nombre del cliente *</span>
              <input
                autoFocus
                required
                minLength={2}
                value={clientDraft.name}
                onChange={(e) =>
                  setClientDraft({ ...clientDraft, name: e.target.value })
                }
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Teléfono</span>
                <input
                  value={clientDraft.phone}
                  onChange={(e) =>
                    setClientDraft({ ...clientDraft, phone: e.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>RNC o cédula</span>
                <input
                  value={clientDraft.legalId}
                  onChange={(e) =>
                    setClientDraft({ ...clientDraft, legalId: e.target.value })
                  }
                />
              </label>
            </div>
            <label className="field">
              <span>Correo electrónico</span>
              <input
                type="email"
                value={clientDraft.email}
                onChange={(e) =>
                  setClientDraft({ ...clientDraft, email: e.target.value })
                }
              />
            </label>
            <CustomerPrivacyNotice />
            {clientError && <p className="form-error">{clientError}</p>}
            <div className="form-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreatingClient(false)}
              >
                Volver
              </Button>
              <Button disabled={clientBusy}>
                {clientBusy ? "Guardando…" : "Guardar y usar cliente"}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {/* 05-M4: buscar por nombre, teléfono o cédula; Enter elige el
                primero. «Consumidor final», si existe, va primero. */}
            <label className="field customer-search">
              <span className="sr-only">Buscar cliente</span>
              <input
                autoFocus
                aria-label="Buscar cliente"
                placeholder="Nombre, teléfono o cédula"
                value={clientQuery}
                onChange={(e) => {
                  setClientQuery(e.target.value);
                  setPickerHint("");
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const first = pickOnEnter(pickable, clientQuery);
                  if (!first) {
                    if (pickable.length)
                      setPickerHint(
                        "Hay varios clientes parecidos: elige uno de la lista.",
                      );
                    return;
                  }
                  setCustomer(first.id);
                  setClientPicker(false);
                  setClientQuery("");
                }}
              />
            </label>
            {!pickable.length && (
              <p className="form-hint">
                Ningún cliente coincide. Créalo con «Nuevo cliente aquí mismo».
              </p>
            )}
            <div className="customer-list">
              {pickable.map((c: any) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setCustomer(c.id);
                    setClientPicker(false);
                    setClientQuery("");
                  }}
                >
                  <UserRound />
                  <span>
                    {c.name}
                    {/* P5 + SEC-05: el selector no muestra el teléfono completo. */}
                    <small>
                      {c.phone
                        ? customerPrivateDisplay(
                            c.phone,
                            seesCustomerPii(user!.permissions),
                          )
                        : null}
                    </small>
                  </span>
                </button>
              ))}
            </div>
            <Button variant="secondary" onClick={() => setCreatingClient(true)}>
              <Plus size={17} />
              Nuevo cliente aquí mismo
            </Button>
          </>
        )}
      </Modal>
      {checkout && (
        <Checkout
          total={total}
          tax={tax}
          lines={totals}
          session={session}
          onClose={() => setCheckout(false)}
          config={config.data}
          customers={customers.data || []}
        />
      )}
      {questions && (
        <QuickQuestions
          products={products.data || []}
          session={session ?? null}
          onClose={() => setQuestions(false)}
        />
      )}
      {held && (
        <HeldSales
          products={products.data || []}
          ready={products.isSuccess}
          holdCurrent={() => saveHeld()}
          onClose={() => setHeld(false)}
        />
      )}
      {camera && (
        <Scanner
          onCode={(code) => {
            scan(code);
            setCamera(false);
          }}
          onClose={() => setCamera(false)}
        />
      )}
    </div>
  );
}

// Tarjetas del catálogo, memorizadas: sólo se vuelven a dibujar si cambia la
// lista (búsqueda, categoría o stock), no con cada tecla de un descuento.
const ProductGrid = memo(function ProductGrid({
  products,
  allowNegativeStock,
  onAdd,
}: {
  products: Product[];
  allowNegativeStock: boolean;
  onAdd: (product: Product) => void;
}) {
  const language = useLanguage();
  return (
    <div className="product-grid">
      {products.map((p) => {
        const stock = isService(p)
          ? Infinity
          : p.variants.reduce((a, v) => a + Number(v.stock), 0);
        return (
          <button
            // Dueña (22-oct): con existencia, colores vivos; agotado, apagado.
            className={
              "product-card " + (stock > 0 ? "in-stock" : "out-of-stock")
            }
            onClick={() => onAdd(p)}
            key={p.id}
            // Categoría con color propio (GV Makeup Studio en rosado).
            style={
              p.category.color && p.category.color !== "#7C3AED"
                ? { borderColor: p.category.color, borderWidth: 2 }
                : undefined
            }
            disabled={
              stock <= 0 && !(allowNegativeStock && !p.category.requiresLot)
            }
          >
            <div className="product-image">
              <img
                src={p.imageUrl || categoryImage(p.category.name)}
                alt={p.name} loading="lazy" decoding="async"
              />
              {stock <= Number(p.minStock) && (
                <Badge tone={stock === 0 ? "danger" : "warning"}>
                  {stock === 0 ? "Agotado" : "Últimas unidades"}
                </Badge>
              )}
              <span className="add-product">
                <Plus size={18} />
              </span>
            </div>
            <div className="product-info">
              <span className="product-category">{p.category.name}</span>
              <h3 title={p.name}>{p.name}</h3>
              <p>
                {p.variants.length > 1
                  ? `${p.variants.length} variantes`
                  : [
                      "Cód. " + p.variants[0]?.sku,
                      attrLabel(p.variants[0]?.attributes || {}),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
              <div className="product-bottom">
                <strong>
                  {formatMoney(
                    Math.min(...p.variants.map((v) => Number(v.price))),
                  )}
                </strong>
                <span>{posStockLabel(stock, isService(p), language)}</span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
});

function HeldSales({
  products,
  ready,
  holdCurrent,
  onClose,
}: {
  products: Product[];
  ready: boolean;
  holdCurrent: () => Promise<boolean>;
  onClose: () => void;
}) {
  const { setCart, setCustomer, setDiscount } = useStore();
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["quotes"],
    queryFn: () => api("/quotes"),
  });
  const heldCustomer = (id?: string | null) =>
    id
      ? (client.getQueryData<any[]>(["customers"]) ?? []).find(
          (c) => c.id === id,
        )?.name
      : undefined;
  const recover = async (quote: any) => {
    if (busy) return;
    // El carrito se arma antes de consumir la venta en espera: si falta un
    // producto, se avisa cuál y no se pierde nada (R9-caja-5).
    if (!ready) {
      toast(
        "El catálogo todavía se está cargando. Intenta en un momento.",
        true,
      );
      return;
    }
    const lines: CartItem[] = [],
      missing: string[] = [];
    for (const i of quote.items) {
      const product = products.find((p) =>
        p.variants.some((v) => v.id === i.variantId),
      );
      const variant = product?.variants.find((v) => v.id === i.variantId);
      if (product && variant)
        lines.push({
          product,
          variant,
          qty: Number(i.qty),
          discountPercent: Number(i.discountPercent ?? 0),
          ...(i.discountAmount
            ? { discountAmount: Number(i.discountAmount) }
            : {}),
        });
      else missing.push(i.name || "un artículo");
    }
    if (!lines.length) {
      toast(
        "Ningún artículo de esta venta sigue a la venta: " +
          missing.join(", ") +
          ".",
        true,
      );
      return;
    }
    const current = useStore.getState().cart;
    const notes = [
      ...(missing.length
        ? [
            "Ya no están a la venta y no se recuperarán: " +
              missing.join(", ") +
              ".",
          ]
        : []),
      // El carrito actual no se reemplaza en silencio: queda en espera.
      ...(current.length
        ? [
            "La venta actual (" +
              current.reduce((a, i) => a + i.qty, 0) +
              " artículos) quedará en espera.",
          ]
        : []),
    ];
    if (
      notes.length &&
      !window.confirm(notes.join("\n") + "\n¿Recuperar esta venta?")
    )
      return;
    setBusy(true);
    try {
      if (current.length && !(await holdCurrent())) return;
      await post("/quotes/" + quote.id + "/convert", {});
      setCart(lines);
      setCustomer(quote.customerId ?? null);
      // Su propio descuento global, no el del carrito anterior (R9-caja-4).
      setDiscount(Number(quote.globalDiscount ?? 0));
      useWholesale.getState().set(!!quote.wholesale);
      onClose();
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setBusy(false);
      await client.invalidateQueries({ queryKey: ["quotes"] });
    }
  };
  return (
    <Modal open onClose={onClose} title="Ventas en espera y cotizaciones">
      <QueryState query={query}>
        {query.data?.length ? (
          query.data.map((quote: any) => (
            <button
              className="held-row"
              key={quote.id}
              disabled={busy}
              onClick={() => recover(quote)}
            >
              <Pause size={18} />
              <span>
                {quote.type === "held" ? "En espera" : "Cotización"}
                <small>
                  {/* 05-B9: de quién es la venta en espera. */}
                  {heldCustomer(quote.customerId)
                    ? heldCustomer(quote.customerId) + " · "
                    : ""}
                  {quote.items.length} artículos ·{" "}
                  {new Date(quote.createdAt).toLocaleString("es-DO", {
                    timeZone: "America/Santo_Domingo",
                  })}
                </small>
                {quote.items.some((i: any) => i.name) && (
                  <small>
                    {quote.items
                      .map((i: any) => i.name)
                      .filter(Boolean)
                      .join(", ")}
                  </small>
                )}
              </span>
              <ChevronRight />
            </button>
          ))
        ) : (
          <Empty
            title="Todo listo para la próxima venta"
            description="Aquí aparecerán los carritos que guardes."
          />
        )}
      </QueryState>
    </Modal>
  );
}

// Cobro que el servidor no contestó y que no se guarda localmente: pudo quedar
// registrado. Se conserva su offlineUuid para que cobrarlo otra vez no registre
// la venta dos veces (R9-offline-1).
let unanswered: { key: string; uuid: string; capturedAt: string } | null = null;
function Checkout({
  total,
  tax,
  lines,
  session,
  onClose,
  config,
  customers,
}: {
  total: number;
  tax: number;
  lines: ReturnType<typeof lineTotals>[];
  session: any;
  onClose: () => void;
  config: any;
  customers: any[];
}) {
  const { cart, customerId, globalDiscount, user, token, online, clearCart } =
    useStore();
  const [courier, setCourier] = useState({
    on: false,
    fee: "",
    name: PRODUCT_MODE ? "" : DEFAULT_COURIER,
  });
  const [payments, setPayments] = useState<SaleInput["payments"]>([]),
    // «usd» es efectivo en dólares: se envía como cash con currency USD.
    [method, setMethod] = useState<
      SaleInput["payments"][number]["method"] | "usd"
    >("cash"),
    [amount, setAmount] = useState(String(total)),
    [details, setDetails] = useState({
      bank: "",
      terminal: "",
      reference: "",
      cardBrand: "Visa",
      cardLast4: "",
      approvalCode: "",
      cardType: "credit" as "credit" | "debit",
    }),
    [pin, setPin] = useState(""),
    [discountReason, setDiscountReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [receipt, setReceipt] = useState<any>(null);
  // Venta a crédito sin pago: confirmación antes de dejar el saldo pendiente.
  const [confirmingCredit, setConfirmingCredit] = useState(false);
  // «Crédito» o «Contraentrega» (dueña, 19-oct): sólo estadística; las dos
  // van con el método `cod` y las mismas reglas de cobro y aprobación.
  const [receivableKind, setReceivableKind] = useState<"credit" | "cod">(
    "credit",
  );
  const [creditNoteId, setCreditNoteId] = useState("");
  const [creditNoteCode, setCreditNoteCode] = useState("");
  // INI-01: a «Consumidor final» no se le fía; la deuda necesita una persona.
  const walkIn = isWalkInCustomer(
    customers.find((c) => c.id === customerId)?.name,
  );
  const [ncfType, setNcfType] = useState<"" | "B01" | "B02">("");
  const [recipientLegalId, setRecipientLegalId] = useState("");
  const notes = useQuery({
    queryKey: ["credit-notes", customerId, creditNoteCode],
    queryFn: () =>
      api(
        "/credit-notes?" +
          new URLSearchParams({
            ...(customerId ? { customerId } : {}),
            ...(creditNoteCode.length === 32 ? { code: creditNoteCode } : {}),
          }),
      ),
    enabled:
      online &&
      (can(user!.permissions, "sale:manage") ||
        !!customerId ||
        creditNoteCode.length === 32),
  });
  // Un cobro sin respuesta del servidor se repite con el mismo offlineUuid
  // mientras el carrito sea el mismo, aunque se haya cerrado la ventana
  // (R9-offline-1).
  const attempt = JSON.stringify([
    session?.id,
    customerId,
    globalDiscount,
    cart.map((i) => [
      i.variant.id,
      i.qty,
      i.discountPercent,
      i.discountAmount ?? 0,
    ]),
  ]);
  const previous = unanswered?.key === attempt ? unanswered : null;
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(!!previous);
  // 05-N3: tras una recarga a mitad del cobro, el borrador devuelve el mismo
  // offlineUuid y la API contesta con la venta ya registrada.
  const recovered = previous ? null : restoredAttempt(attempt);
  const uuid = useRef(previous?.uuid ?? recovered?.uuid ?? crypto.randomUUID());
  const captured = useRef<string | null>(
    previous?.capturedAt ?? recovered?.capturedAt ?? null,
  );
  const client = useQueryClient();
  let payment = { paid: 0, pending: total, change: 0 };
  try {
    payment = paymentTotals(total, payments);
  } catch {
    /* El formulario evita el exceso de pagos sin efectivo. */
  }
  // M-2: la API suma además la deuda abierta del cliente, que la caja no
  // conoce. Si responde que hace falta el PIN, se pide aquí y la cajera
  // reintenta con el mismo cobro (mismo offlineUuid). Vale sólo para este
  // carrito, cliente y pagos: cambiar cualquiera vuelve a la regla local.
  const pinRequest = attempt + JSON.stringify(payments);
  const [serverPinFor, setServerPinFor] = useState<string | null>(null);
  const [serverPinMessage, setServerPinMessage] = useState("");
  const [largeForeignFor, setLargeForeignFor] = useState<string | null>(null);
  const confirmingLargeForeign = largeForeignFor === pinRequest;
  const serverAskedPin = serverPinFor === pinRequest;
  const localCreditReason = receivableApprovalReason(
    payments,
    config,
    can(user!.permissions, "sale:manage"),
  );
  const discountNeedsPin =
    !can(user!.permissions, "sale:manage") &&
    cart.some(
      (i) =>
        manualDiscount(i, globalDiscount) > (config?.sellerDiscountLimit ?? 10),
    );
  const noteNeedsPin = payments.some(
    (p) => p.method === "credit_note" && !p.creditNoteCode,
  );
  const pinReason =
    serverAskedPin && serverPinMessage
      ? serverPinMessage
      : localCreditReason
        ? receivableApprovalMessage(localCreditReason, config)
        : discountNeedsPin
          ? `El descuento supera ${config?.sellerDiscountLimit ?? 10} % permitido al cajero.`
          : noteNeedsPin
            ? "La nota de crédito necesita aprobación del gerente."
            : "Esta venta necesita aprobación del gerente.";
  // Crédito y contraentrega usan la misma regla que la API (D-01): la
  // contraentrega de quien no gestiona ventas pide el PIN sobre el umbral, o
  // siempre si las ventas a crédito no están habilitadas.
  const needsPin =
    serverAskedPin ||
    receivableNeedsApproval(
      payments,
      config,
      can(user!.permissions, "sale:manage"),
    ) ||
    noteNeedsPin ||
    discountNeedsPin;
  const hasDiscount =
    globalDiscount > 0 ||
    cart.some(
      (item) =>
        item.discountPercent > 0 || Number(item.discountAmount ?? 0) > 0,
    );
  const knownCosts =
    cart.length > 0 &&
    cart.every(
      (item) =>
        item.variant.costAvg !== undefined &&
        Number.isFinite(Number(item.variant.costAvg)),
    );
  const estimatedCost = cart.reduce(
    (sum, item) => sum + Number(item.variant.costAvg ?? 0) * item.qty,
    0,
  );
  const saleMargin = knownCosts ? margin(total, estimatedCost) : null;
  // Aviso, no bloqueo: el motivo del descuento ya es obligatorio.
  const belowCostWarning = hasDiscount && knownCosts && total < estimatedCost;
  const lowMarginWarning =
    !belowCostWarning &&
    hasDiscount &&
    can(user!.permissions, "profit:read") &&
    saleMargin !== null &&
    saleMargin < Number(config?.lowMargin ?? 15);
  // Pago en dólares (dueña, 25-oct): tasa de Configuración; el vuelto y lo
  // pendiente siguen en pesos.
  // Cuatro decimales, como la API (Configuración puede guardar más).
  const usdRate = Math.round((Number(config?.usdRate) || 0) * 10000) / 10000;
  const usdFor = (dop: number) =>
    usdRate ? String(Math.ceil((dop / usdRate) * 100) / 100) : "";
  const addPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const value = Number(amount);
    if (method === "usd" && !usdRate) {
      setError(
        "No hay tasa del dólar en Configuración: no se puede cobrar en dólares.",
      );
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError("Indica un monto positivo.");
      return;
    }
    if (method === "credit_note" && !creditNoteId) {
      setError("Selecciona una nota de crédito.");
      return;
    }
    if ((method === "credit" || method === "cod") && !customerId) {
      setError("Selecciona el cliente para el crédito / contraentrega.");
      return;
    }
    if ((method === "credit" || method === "cod") && walkIn) {
      setError(WALK_IN_DEBT);
      return;
    }
    const next: SaleInput["payments"] = [
      ...payments,
      method === "usd"
        ? {
            method: "cash",
            currency: "USD",
            amountUsd: value,
            usdRate,
            amount: usdToDop(value, usdRate),
          }
        : {
            method,
            amount: value,
            ...(method === "credit_note"
              ? { creditNoteId, ...(creditNoteCode ? { creditNoteCode } : {}) }
              : {}),
            ...(method === "card"
              ? {
                  cardBrand: details.cardBrand,
                  cardType: details.cardType,
                  cardLast4: details.cardLast4,
                  approvalCode: details.approvalCode,
                  // Terminal elegido de la lista de Configuración.
                  ...(details.terminal ? { bank: details.terminal } : {}),
                }
              : method === "transfer"
                ? { bank: details.bank, reference: details.reference }
                : {}),
          },
    ];
    try {
      const result = paymentTotals(total, next);
      setPayments(next);
      setAmount(
        method === "usd" ? usdFor(result.pending) : String(result.pending),
      );
      setDetails({
        ...details,
        reference: "",
        cardLast4: "",
        approvalCode: "",
      });
    } catch (e: any) {
      setError(e.message);
    }
  };
  // «Vender a crédito (queda pendiente)»: lo que falta por cobrar pasa a
  // crédito / contraentrega sin escribir montos (mismo método `cod` de D-01).
  const startCredit = () => {
    setError("");
    if (walkIn) {
      setError(WALK_IN_DEBT);
      return;
    }
    if (!customerId) {
      setError(
        "Para vender a crédito primero elige al cliente: cierra esta ventana, pulsa «Selecciona el cliente» (o F4) y elige o crea al cliente. Sin cliente no se puede dejar una venta pendiente.",
      );
      return;
    }
    if (!online) {
      setError(
        "Las ventas a crédito necesitan conexión. Espera a que vuelva el internet para dejar esta venta pendiente.",
      );
      return;
    }
    if (payment.pending <= 0) return;
    setPayments([...payments, { method: "cod", amount: payment.pending }]);
    setConfirmingCredit(true);
  };
  const cancelCredit = () => {
    setPayments(payments.filter((p) => p.method !== "cod"));
    setConfirmingCredit(false);
    setError("");
  };
  const creditAmount = payments
    .filter((p) => p.method === "cod")
    .reduce((a, p) => a + p.amount, 0);
  // Cuentas y terminales fijos (Configuración, orden de la dueña 20-oct).
  const transferAccounts: string[] = config?.transferAccounts ?? [];
  const cardTerminals: string[] = config?.cardTerminals ?? [];
  // «Con envío» solo con transferencia o tarjeta (orden 3af).
  const courierAllowed = payments.some(
    (p) => p.method === "transfer" || p.method === "card",
  );
  const withCourier = courierAllowed && courier.on && Number(courier.fee) > 0;
  const finishHint = busy
    ? ""
    : !payments.length
      ? "Todavía no hay pagos. Agrega el pago del cliente o, si no paga ahora, pulsa «Vender a crédito (queda pendiente)»."
      : payment.pending > 0
        ? `Faltan ${formatMoney(payment.pending)} por cubrir. Agrega otro pago o pulsa «Vender a crédito (queda pendiente)» para dejar ese monto pendiente.`
        : needsPin && !pin
          ? pinReason + " Escribe el PIN de un gerente para aprobar esta venta."
          : hasDiscount && discountReason.trim().length < 3
            ? "Escribe el motivo del descuento."
            : "";
  const finish = async () => {
    if (courierAllowed && courier.on && !(Number(courier.fee) > 0)) {
      setError("Escribe el monto del envío o quita la casilla «Con envío».");
      return;
    }
    if (!customerId && config?.requireCustomer !== false) {
      setError("Selecciona o crea el cliente antes de vender.");
      return;
    }
    // NCF-02: también offline; si no, la venta se rechazaría al sincronizar.
    if (ncfType && recipientLegalId && !/^(\d{9}|\d{11})$/.test(recipientLegalId)) {
      setError("El RNC lleva 9 dígitos y la cédula 11.");
      return;
    }
    setBusy(true);
    setError("");
    const baseInput: SaleInput = {
      offlineUuid: uuid.current,
      capturedAt:
        captured.current ?? (captured.current = new Date().toISOString()),
      customerId,
      cashSessionId: session.id,
      items: cart.map((i) => ({
        variantId: i.variant.id,
        qty: i.qty,
        discountPercent: i.discountPercent,
        discountAmount: i.discountAmount,
      })),
      globalDiscount,
      ...(hasDiscount ? { discountReason: discountReason.trim() } : {}),
      expectedTotal: total,
      ...(ncfType
        ? { ncfType, ...(recipientLegalId ? { recipientLegalId } : {}) }
        : {}),
      payments,
      ...(payments.some((p) => p.method === "cod") ? { receivableKind } : {}),
      ...(pin ? { managerPin: pin } : {}),
      ...wholesaleField(),
      ...(withCourier
        ? {
            courierFee: Number(courier.fee),
            courierName: courier.name.trim() || DEFAULT_COURIER,
          }
        : {}),
    };
    const input: SaleInput = confirmingLargeForeign
      ? largeForeignRetryInput(baseInput, pin)
      : baseInput;
    // El ticket lleva el descuento de cada línea para que cuadre con el total
    // cobrado (R9-caja-9).
    // 05-M8: con la variante (talla, color, sabor, tono): dos «Shaker
    // FitStore» de distinto color ya no se confunden en el ticket.
    const snapshot = cart.map((i, index) => ({
      variantId: i.variant.id,
      name: lineName(i),
      sku: i.variant.sku,
      qty: i.qty,
      unitPrice: Number(i.variant.price),
      discount: lines[index]?.discount ?? 0,
      lineTotal: lines[index]?.total ?? 0,
    }));
    // 05-N3: el offlineUuid del cobro queda en el borrador antes de enviarlo.
    await rememberAttempt({
      key: attempt,
      uuid: uuid.current,
      capturedAt: input.capturedAt!,
    });
    try {
      const preserveUnanswered = async (): Promise<never> => {
        setAwaitingConfirmation(true);
        unanswered = {
          key: attempt,
          uuid: uuid.current,
          capturedAt: captured.current!,
        };
        // Nunca se conserva el PIN del gerente. Si la petición no llegó y la
        // operación lo requería, la sincronización quedará para revisión; si
        // sí llegó, el UUID basta para recuperar la venta ya registrada.
        const { managerPin: discardedPin, ...recoveryInput } = input;
        void discardedPin;
        let preserved = false;
        try {
          await localDB.sales.put({
            id: uuid.current,
            userId: user!.id,
            userName: user!.name,
            branchId: user!.branchId,
            input: recoveryInput,
            status: "pending",
            createdAt: Date.now(),
            receipt: {
              number: "PENDIENTE-" + uuid.current.slice(0, 8),
              total,
              taxTotal: tax,
              snapshot,
              uncertain: true,
            },
          });
          preserved = true;
        } catch {
          // La memoria de esta pestaña aún conserva el UUID. El mensaje
          // siguiente indica qué hacer si IndexedDB no estaba disponible.
        }
        throw new Error(
          preserved
            ? "No hubo respuesta del servidor: la venta quedó pendiente de confirmación con el mismo código. No la cobres otra vez; al volver la conexión se comprobará automáticamente sin duplicarla."
            : "No hubo respuesta del servidor: no se sabe si la venta quedó registrada. Mantén este carrito y, cuando vuelva la conexión, pulsa «Finalizar venta» otra vez con los mismos pagos; si ya quedó registrada, no se cobra dos veces.",
        );
      };
      // Sólo con la opción habilitada una venta iniciada offline queda en este
      // equipo y descuenta el stock local. Si una petición en línea perdió la
      // respuesta, se conserva aparte para confirmar su UUID sin asumir que
      // se completó ni volver a descontar inventario (R9-offline-1/2).
      const saveLocal = async (fallback: boolean) => {
        await requireLocalLicenseWrite();
        const offlineAction = offlineSaleAction(
          config?.allowOfflineSales,
          fallback,
        );
        if (offlineAction !== "save") {
          if (offlineAction === "retry") {
            // La petición pudo llegar antes del corte. Se conserva el mismo
            // UUID también tras una recarga, pero no se imprime, no se limpia
            // el carrito ni se descuenta stock local hasta confirmarla.
            return preserveUnanswered();
          }
          throw new Error(
            "Las ventas sin conexión están desactivadas para evitar conflictos de inventario entre varias cajas. Conéctate para cobrar o pide al administrador que revise «Permitir ventas sin conexión» en Configuración › Negocio y reglas › Editar configuración.",
          );
        }
        // Contraentrega: queda un saldo pendiente en el servidor, como el crédito.
        const credit = payments.some(
          (p) =>
            p.method === "credit" ||
            p.method === "credit_note" ||
            p.method === "cod",
        );
        // Sin respuesta (504 o conexión cortada tras enviar), un crédito o
        // una venta con PIN pudo quedar registrada. La misma ruta de
        // recuperación persistente evita duplicar la deuda tras una recarga.
        if (fallback && (credit || needsPin)) {
          // La política activa permite guardar efectivo localmente, pero no
          // autoriza completar créditos o aprobaciones sin confirmación.
          return preserveUnanswered();
        }
        if (credit)
          throw new Error(
            "Las ventas a crédito, contraentrega y notas de crédito requieren conexión.",
          );
        if (needsPin)
          throw new Error(
            "Un gerente debe aprobar descuentos superiores al límite en línea.",
          );
        const local = {
          number: "LOCAL-" + uuid.current.slice(0, 8),
          total,
          taxTotal: tax,
          payments: payments.map((p) => ({
            ...p,
            change: p.method === "cash" ? payment.change : 0,
          })),
          offline: true,
        };
        await localDB.sales.put({
          id: uuid.current,
          userId: user!.id,
          userName: user!.name,
          branchId: user!.branchId,
          input,
          status: "pending",
          createdAt: Date.now(),
          receipt: { ...local, snapshot },
        });
        await discountLocalStock(client, input.items);
        return local;
      };
      let sale: any;
      let confirmedOnline = false;
      if (!online) sale = await saveLocal(false);
      else {
        try {
          // Con plazo: en un corte con el router encendido la petición se
          // quedaba sin respuesta minutos, con la venta en «ocupado»
          // (R9-offline-1).
          sale = await api("/sales", {
            method: "POST",
            body: JSON.stringify(input),
            timeout: ANSWER_TIMEOUT,
          });
          confirmedOnline = true;
        } catch (e: any) {
          if (!isNetworkError(e)) throw e;
          sale = await saveLocal(true);
        }
      }
      if (confirmedOnline)
        await localDB.sales.delete(uuid.current).catch(() => {});
      setAwaitingConfirmation(false);
      unanswered = null;
      // 05-N3: el borrador del carrito se borra ya, antes del recibo: una
      // recarga justo después de cobrar no debe resucitar esta venta.
      await discardCartDraft();
      // En línea, el ticket usa los importes que guardó el servidor (una
      // línea puede repartirse en varios lotes); sin conexión, los de la caja.
      const sum = (rows: any[], key: string) =>
        money(rows.reduce((a, r) => a.plus(r[key] ?? 0), d(0)));
      const printed = snapshot.map((line) => {
        const rows = (sale.items ?? []).filter(
          (r: any) => r.variantId === line.variantId,
        );
        return rows.length
          ? {
              ...line,
              discount: sum(rows, "discount"),
              lineTotal: sum(rows, "lineTotal"),
              // G15: la promoción automática que aplicó el servidor.
              promotionName: rows.find((r: any) => r.promotionName)
                ?.promotionName,
            }
          : line;
      });
      // Impresión automática del recibo (Ajustes).
      const cashPaid = cashDrawerRequired(payments);
      const drawerAuthorization =
        cashPaid && confirmedOnline && isNativeDesktop() && token
          ? { accessToken: token, saleId: sale.id, automatic: true as const }
          : undefined;
      setReceipt({
        ...sale,
        snapshot: printed,
        // A1: el cliente se guarda en el recibo antes de vaciar el carrito
        // (clearCart deja customerId en null); si no, el ticket de un crédito
        // o contraentrega decía «Consumidor final» y WhatsApp salía sin
        // destinatario.
        customer: customers.find((c) => c.id === customerId) ?? null,
        cashierName: user!.name,
        wholesale: !!input.wholesale,
        change: payment.change,
        tendered: payments,
        createdAt: sale.createdAt ?? new Date().toISOString(),
        drawerAuthorization,
      });
      if (sale.belowCost)
        toast(
          "Esta venta queda por debajo del costo. Quedó registrada con el motivo del descuento.",
          true,
        );
      if (config?.autoPrintReceipt) printSoon(drawerAuthorization);
      else if (drawerAuthorization)
        void nativeOpenDrawer(drawerAuthorization).catch((error) =>
          toast(String(error?.message ?? error), true),
        );
      clearCart();
      refreshAfterSale(client);
    } catch (e: any) {
      // Un precio o una promoción cambiaron en otro equipo: antes la única
      // salida era quitar y volver a agregar la línea. Se leen catálogo,
      // promociones y ajustes, el carrito toma los precios nuevos y se dice
      // cuáles cambiaron; el cobro ya muestra el total nuevo (R9-offline-3).
      if (isLargeForeignConfirmationError(e)) {
        setLargeForeignFor(pinRequest);
        if (!can(user!.permissions, "sale:manage")) {
          setServerPinFor(pinRequest);
          setServerPinMessage(e.message);
        }
        setError(
          e.message +
            (can(user!.permissions, "sale:manage")
              ? " Confirma el monto para reenviar el mismo cobro."
              : " Escribe el PIN de un gerente y confirma el monto."),
        );
      } else if (/precios o promociones cambiaron/i.test(e.message))
        setError(await reprice().catch(() => e.message));
      // M-2: la deuda del cliente supera el umbral (o cambió mientras se
      // cobraba): se muestra el campo del PIN para reintentar.
      else if (/requiere el PIN de un gerente/i.test(e.message)) {
        setServerPinFor(pinRequest);
        setServerPinMessage(e.message);
        setError(
          e.message +
            (pin
              ? ""
              : " Escribe el PIN del gerente y pulsa «Finalizar venta»."),
        );
      }
      // El cobro sin respuesta sí quedó registrado, pero con otros pagos: en
      // esta ventana no se vuelve a cobrar (R9-offline-1).
      else if (/UUID ya corresponde/i.test(e.message)) {
        setAwaitingConfirmation(false);
        unanswered = null;
        setError(
          "El cobro anterior sí quedó registrado, con otros pagos. Revísalo en Ventas antes de cobrar otra vez.",
        );
      } else setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const reprice = async () => {
    const before = new Map(
      cart.map((i) => [i.variant.id, Number(i.variant.price)]),
    );
    await Promise.all(
      ["catalog", "promotions", "settings"].map((key) =>
        client.refetchQueries({ queryKey: [key] }),
      ),
    );
    refreshCart(client.getQueryData<Product[]>(["catalog"]) ?? []);
    const changes = useStore
      .getState()
      .cart.filter(
        (i) =>
          before.has(i.variant.id) &&
          before.get(i.variant.id) !== Number(i.variant.price),
      )
      .map((item) => ({ item, before: before.get(item.variant.id)! }));
    return (
      (changes.length
        ? "Los precios cambiaron: " + priceChanges(changes) + "."
        : "Las promociones cambiaron.") +
      " El total ya está actualizado: revisa los pagos y finaliza otra vez."
    );
  };
  // Si esta ventana sigue abierta, al recuperar conexión confirma el mismo
  // UUID y sólo entonces muestra el recibo y limpia el carrito. La cola puede
  // sincronizarlo a la vez; ambas rutas son idempotentes.
  useEffect(() => {
    if (!online || !awaitingConfirmation || busy || receipt) return;
    setAwaitingConfirmation(false);
    void finish();
  }, [online, awaitingConfirmation, busy, receipt]);
  if (receipt) {
    const envio = courierCharge(receipt);
    const envioText = envio
      ? `\nEnvío (mensajero ${envio.name}): ${formatMoney(envio.fee)}\nTotal pagado: ${formatMoney(envio.paid)}`
      : "";
    const text = `${config?.name || "Norexos"} · Recibo ${receipt.number}\nTotal: ${formatMoney(receipt.total)}${envioText}\n${receipt.ncf ? "NCF " + receipt.ncf : NON_FISCAL_LEGEND}\nGracias por tu compra.`;
    const customer = receipt.customer;
    // SEC-05: un dato enmascarado («•••••••123») no es un destinatario; la
    // cajera elige el contacto en WhatsApp o en el correo.
    const contact = (value?: string | null) =>
      value && !value.includes("•") ? value : "";
    return (
      <Modal open title="¡Una venta más, una meta más cerca!" onClose={onClose}>
        <div className="sale-success">
          <div className="success-circle">
            <Check size={36} />
          </div>
          <h2>{formatMoney(receipt.total)}</h2>
          <p>{receipt.number}</p>
          {receipt.offline ? (
            <Badge tone="warning">
              Guardada en este dispositivo · Pendiente de sincronizar
            </Badge>
          ) : (
            <Badge tone="success">Venta registrada</Badge>
          )}
          <WholesaleNotice on={!!receipt.wholesale} />
          {Number(receipt.creditBalance) > 0 && (
            <div className="credit-pending-notice" role="status">
              <Badge tone="warning">CRÉDITO · PENDIENTE DE PAGO</Badge>
              <p>
                Pendiente de cobro:{" "}
                <strong>{formatMoney(receipt.creditBalance)}</strong>
              </p>
              <small>
                Venta registrada. La caja no recibió dinero por esa parte; un se
                cobra después en Créditos pendientes, en la pestaña Caja.
              </small>
            </div>
          )}
          <p>
            Cambio: <strong>{formatMoney(receipt.change)}</strong>
          </p>
        </div>
        <div className="receipt-actions">
          <Button className="print-big" onClick={() => window.print()}>
            <Printer size={20} />
            Imprimir recibo
          </Button>
          {receipt.drawerAuthorization && (
            // CPC-10: un reintento de la misma venta si el pulso no llegó;
            // la API lo permite solo mientras el equipo no confirmó el envío.
            <Button
              variant="secondary"
              onClick={() =>
                void nativeOpenDrawer({
                  ...receipt.drawerAuthorization,
                  accessToken: token ?? "",
                })
                  .then(() => toast("Gaveta: reintento enviado."))
                  .catch((e) => toast(String(e?.message ?? e), true))
              }
            >
              Abrir gaveta otra vez
            </Button>
          )}
          {!receipt.offline && (
            <Button
              variant="secondary"
              onClick={() =>
                download(
                  "/sales/" + receipt.id + "/receipt.pdf",
                  receipt.number + ".pdf",
                ).catch((e) => toast(e.message, true))
              }
            >
              <FileText size={17} />
              Recibo PDF
            </Button>
          )}
          <a
            className="button secondary"
            target="_blank"
            rel="noreferrer"
            href={
              "https://wa.me/" +
              contact(customer?.phone).replace(/\D/g, "") +
              "?text=" +
              encodeURIComponent(text)
            }
          >
            <Send size={17} />
            WhatsApp
          </a>
          <a
            className="button secondary"
            href={
              "mailto:" +
              contact(customer?.email) +
              "?subject=" +
              encodeURIComponent("Recibo " + receipt.number) +
              "&body=" +
              encodeURIComponent(text)
            }
          >
            <Mail size={17} />
            Correo
          </a>
        </div>
        <Button className="full-width" onClick={onClose}>
          Nueva venta <Plus size={18} />
        </Button>
        <PrintSheet width={config?.receiptWidth}>
          <InvoicePrint sale={receipt} config={config} customer={customer} />
        </PrintSheet>
      </Modal>
    );
  }
  return (
    <Modal
      open
      title="Todo listo para cobrar"
      onClose={onClose}
      hasData={
        payments.length > 0 ||
        amount !== String(total) ||
        pin !== "" ||
        discountReason !== "" ||
        courier.on ||
        creditNoteCode !== "" ||
        recipientLegalId !== "" ||
        Boolean(
          details.bank ||
            details.terminal ||
            details.reference ||
            details.cardLast4 ||
            details.approvalCode,
        )
      }
    >
      <div className="payment-total">
        <span>Total de esta venta</span>
        <h2>{formatMoney(total)}</h2>
        <small>
          ITBIS {config?.taxIncluded === false ? "" : "incluido"} ·{" "}
          {formatMoney(tax)}
        </small>
        <WholesaleNotice />
      </div>
      {needsPin && (
        <label className="field checkout-pin">
          <span>PIN del gerente para aprobar la venta · {pinReason}</span>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            pattern="[0-9]{4,6}"
          />
        </label>
      )}
      {!(confirmingCredit && creditAmount > 0) && payment.pending > 0 && (
        <div className="credit-shortcut">
          <p>
            ¿El cliente no paga ahora? La venta se hace igual y queda como
            crédito pendiente.
          </p>
          <Button
            variant="secondary"
            className="full-width"
            onClick={startCredit}
          >
            <Truck size={18} />
            Vender a crédito (queda pendiente)
          </Button>
        </div>
      )}
      {confirmingCredit && creditAmount > 0 && (
        <div
          className="credit-confirm"
          role="group"
          aria-label="Confirmar crédito"
        >
          <strong>Confirma la venta a crédito</strong>
          <div
            className="segmented"
            role="group"
            aria-label="Tipo de venta por cobrar"
          >
            {(
              [
                ["credit", "Crédito (paga después)"],
                ["cod", "Contraentrega (paga al recibir)"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={receivableKind === id ? "active" : ""}
                aria-pressed={receivableKind === id}
                onClick={() => setReceivableKind(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <p>
            {formatMoney(creditAmount)} quedan pendientes a nombre de{" "}
            <b>
              {customers.find((c) => c.id === customerId)?.name ?? "el cliente"}
            </b>
            . El cliente se lleva la mercancía sin pagar esa parte, la caja no
            recibe ese dinero y solo un administrador podrá cobrarlo.
          </p>
          {needsPin && (
            <small>{pinReason} Escribe el PIN del gerente arriba.</small>
          )}
          <div className="credit-confirm-actions">
            <Button variant="secondary" onClick={cancelCredit} disabled={busy}>
              Cancelar
            </Button>
            <Button
              variant="success"
              onClick={finish}
              disabled={
                busy ||
                (needsPin && !pin) ||
                (hasDiscount && discountReason.trim().length < 3)
              }
            >
              <Check size={18} />
              {busy ? "Registrando…" : "Sí, vender a crédito"}
            </Button>
          </div>
        </div>
      )}
      <div className="payment-methods">
        {[
          { id: "cash", label: "Efectivo", icon: Banknote },
          { id: "usd", label: "Dólares (US$)", icon: Banknote },
          { id: "card", label: "Tarjeta", icon: CreditCard },
          { id: "transfer", label: "Transferencia", icon: Landmark },
          { id: "credit_note", label: "Nota de crédito", icon: FileText },
          {
            id: "cod",
            kind: "cod" as const,
            label: "Contraentrega",
            icon: Truck,
          },
          { id: "cod", kind: "credit" as const, label: "Crédito", icon: Truck },
        ].map((m) => (
          <button
            className={
              method === m.id && (!m.kind || m.kind === receivableKind)
                ? "active"
                : ""
            }
            aria-pressed={
              method === m.id && (!m.kind || m.kind === receivableKind)
            }
            key={m.label}
            onClick={() => {
              setMethod(m.id as any);
              if (m.kind) setReceivableKind(m.kind);
              setAmount(
                m.id === "usd"
                  ? usdFor(payment.pending)
                  : String(payment.pending),
              );
            }}
          >
            <m.icon size={22} />
            {m.label}
          </button>
        ))}
      </div>
      {!courierAllowed && (
        <small className="courier-hint">
          ¿Con envío? Elige Transferencia o Tarjeta y agrega el pago.
        </small>
      )}
      {(config?.ncfMode === "prepared" || config?.ncfMode === "sequences") && (
        <div className="form-grid">
          <label className="field">
            <span>Solicitud de NCF</span>
            <select
              value={ncfType}
              onChange={(e) => setNcfType(e.target.value as any)}
            >
              <option value="">
                {config?.ncfMode === "sequences"
                  ? "B02 · Consumidor final (por defecto)"
                  : "Sin solicitud"}
              </option>
              <option value="B01">B01 · Crédito fiscal</option>
              <option value="B02">B02 · Consumidor final</option>
            </select>
          </label>
          {ncfType === "B01" && (
            <label className="field">
              <span>RNC o cédula del cliente</span>
              <input
                pattern="[0-9]{9}|[0-9]{11}"
                value={recipientLegalId}
                onChange={(e) => setRecipientLegalId(e.target.value)}
              />
            </label>
          )}
          <small>
            {config?.ncfMode === "sequences"
              ? "El NCF se asigna al completar la venta. Si el cliente tiene RNC o cédula guardado, se usa para el B01."
              : "No emite NCF: solo prepara la solicitud. El comprobante sigue siendo interno hasta configurar las secuencias de NCF."}
          </small>
        </div>
      )}
      <form onSubmit={addPayment}>
        {method === "credit_note" && (
          <p className="cod-hint" role="note">
            La nota de crédito es saldo a favor del cliente por una devolución:
            no sirve para vender sin pago. Si el cliente no paga ahora, pulsa
            «Vender a crédito (queda pendiente)».
          </p>
        )}
        {method === "credit_note" && (
          <label className="field">
            <span>Código impreso de la nota</span>
            <input
              value={creditNoteCode}
              maxLength={32}
              onChange={(e) => {
                setCreditNoteCode(e.target.value.trim().toUpperCase());
                setCreditNoteId("");
              }}
            />
            <small>
              Las notas sin cliente requieren código. Las demás pueden aprobarse
              con PIN de gerente.
            </small>
          </label>
        )}
        {method === "credit_note" && (
          <label className="field">
            <span>Nota de crédito disponible</span>
            <select
              required
              value={creditNoteId}
              onChange={(e) => setCreditNoteId(e.target.value)}
            >
              <option value="">Seleccionar…</option>
              {notes.data
                ?.filter(
                  (n: any) => !n.customerId || n.customerId === customerId,
                )
                .map((n: any) => (
                  <option key={n.id} value={n.id}>
                    {n.number} · {formatMoney(n.balance)}
                  </option>
                ))}
            </select>
          </label>
        )}
        {method === "cod" && (
          <p className="cod-hint">
            Crédito / contraentrega: la mercancía sale ahora y el saldo queda a
            nombre del cliente. Después, cualquier cajera puede cobrarlo en
            efectivo desde Caja; la tarjeta y la transferencia las registra la
            administración.
          </p>
        )}
        <label className="field">
          <span>
            {method === "usd" ? "Monto en dólares (US$)" : "Monto del pago"}
          </span>
          <input
            autoFocus
            type="number"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {method === "usd" && (
            <small className="usd-hint" role="note">
              {usdRate
                ? `Tasa RD$ ${usdRate} por US$ 1 · Equivale a ${formatMoney(
                    Number(amount) > 0 ? usdToDop(Number(amount), usdRate) : 0,
                  )}. El cambio se da en pesos.`
                : "No hay tasa del dólar en Configuración: no se puede cobrar en dólares."}
            </small>
          )}
        </label>
        {method === "cash" && (
          <div className="quick-bills">
            <button
              type="button"
              onClick={() => setAmount(String(payment.pending))}
            >
              Exacto
            </button>
            {[100, 200, 500, 1000, 2000].map((value) => (
              <button
                type="button"
                onClick={() => setAmount(String(value))}
                key={value}
              >
                {value.toLocaleString()}
              </button>
            ))}
          </div>
        )}
        {method === "card" && (
          <div className="form-grid">
            <label className="field">
              <span>Últimos 4 dígitos</span>
              <input
                required
                pattern="[0-9]{4}"
                maxLength={4}
                inputMode="numeric"
                value={details.cardLast4}
                onChange={(e) =>
                  setDetails({ ...details, cardLast4: e.target.value })
                }
              />
            </label>
            <label className="field">
              <span>Número de aprobación</span>
              <input
                required
                value={details.approvalCode}
                onChange={(e) =>
                  setDetails({ ...details, approvalCode: e.target.value })
                }
              />
            </label>
            <label className="field">
              <span>Marca</span>
              <select
                value={details.cardBrand}
                onChange={(e) =>
                  setDetails({ ...details, cardBrand: e.target.value })
                }
              >
                <option>Visa</option>
                <option>Mastercard</option>
                <option>Amex</option>
              </select>
            </label>
            {cardTerminals.length > 0 && (
              <label className="field">
                <span>Terminal</span>
                <select
                  required
                  value={details.terminal}
                  onChange={(e) =>
                    setDetails({ ...details, terminal: e.target.value })
                  }
                >
                  <option value="">Elige el terminal…</option>
                  {cardTerminals.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Tipo de tarjeta</span>
              <select
                value={details.cardType}
                onChange={(e) =>
                  setDetails({ ...details, cardType: e.target.value as any })
                }
              >
                <option value="credit">Crédito</option>
                <option value="debit">Débito</option>
              </select>
            </label>
          </div>
        )}
        {method === "transfer" && (
          <div className="form-grid">
            <label className="field">
              <span>Cuenta donde cayó</span>
              {transferAccounts.length ? (
                <select
                  required
                  value={details.bank}
                  onChange={(e) =>
                    setDetails({ ...details, bank: e.target.value })
                  }
                >
                  <option value="">Elige la cuenta…</option>
                  {transferAccounts.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  required
                  value={details.bank}
                  onChange={(e) =>
                    setDetails({ ...details, bank: e.target.value })
                  }
                />
              )}
            </label>
            <label className="field">
              <span>Referencia</span>
              <input
                required
                value={details.reference}
                onChange={(e) =>
                  setDetails({ ...details, reference: e.target.value })
                }
              />
            </label>
          </div>
        )}
        <Button
          variant="secondary"
          className="full-width"
          disabled={payment.pending <= 0}
        >
          <Plus size={16} />
          Agregar pago
        </Button>
      </form>
      <div className="payment-list">
        {payments.map((p, index) => (
          <div key={index}>
            <span>
              {p.currency === "USD"
                ? `Dólares US$ ${p.amountUsd}`
                : (METHOD_LABEL[p.method] ?? p.method)}
              <small>{p.approvalCode || p.reference || ""}</small>
            </span>
            <strong>{formatMoney(p.amount)}</strong>
            <button
              aria-label="Quitar pago"
              onClick={() =>
                setPayments(payments.filter((_, i) => i !== index))
              }
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
      <div className="payment-balance">
        <div>
          <span>Pendiente</span>
          <strong>{formatMoney(payment.pending)}</strong>
        </div>
        <div>
          <span>Cambio</span>
          <strong className="green-text">{formatMoney(payment.change)}</strong>
        </div>
      </div>
      {courierAllowed && (
        <div className="courier-at-checkout">
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={courier.on}
              onChange={(e) => setCourier({ ...courier, on: e.target.checked })}
            />
            Con envío (el cliente pagó el envío junto con la transferencia o
            tarjeta)
          </label>
          {courier.on && (
            <div className="form-grid">
              <label className="field">
                <span>Monto del envío</span>
                <input
                  type="number"
                  min="1"
                  max="5000"
                  step="0.01"
                  inputMode="decimal"
                  value={courier.fee}
                  onChange={(e) =>
                    setCourier({ ...courier, fee: e.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Mensajero</span>
                <input
                  maxLength={100}
                  value={courier.name}
                  onChange={(e) =>
                    setCourier({ ...courier, name: e.target.value })
                  }
                />
              </label>
              <small className="full">
                El envío va aparte del total de productos: no es venta ni
                ganancia. Queda para pagarle al mensajero y para cuadrar la
                transferencia.
              </small>
            </div>
          )}
        </div>
      )}
      {belowCostWarning && (
        <p className="form-error" role="alert">
          Esta venta queda por debajo del costo. Escribe el motivo del
          descuento.
        </p>
      )}
      {lowMarginWarning && (
        <p className="cod-hint" role="status">
          Esta venta queda con margen {saleMargin} %. El aviso es informativo.
        </p>
      )}
      {hasDiscount && (
        <label className="field">
          <span>Motivo del descuento</span>
          <input
            required
            minLength={3}
            maxLength={300}
            value={discountReason}
            onChange={(e) => setDiscountReason(e.target.value)}
            placeholder="Ej.: promoción autorizada o cliente frecuente"
          />
          <small>Quedará registrado en la auditoría de la venta.</small>
        </label>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <Button
        variant="success"
        className="full-width"
        disabled={
          busy ||
          !payments.length ||
          payment.pending > 0 ||
          (needsPin && !pin) ||
          (hasDiscount && discountReason.trim().length < 3)
        }
        onClick={finish}
      >
        <Check size={19} />
        {busy
          ? "Registrando…"
          : confirmingLargeForeign
            ? "Sí, el monto en dólares es correcto"
            : "Finalizar venta"}
      </Button>
      {finishHint && (
        <p className="finish-hint" role="status">
          {finishHint}
        </p>
      )}
    </Modal>
  );
}
function Scanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let controls: { stop: () => void } | undefined;
    let stopped = false;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (stopped) return;
        const reader = new BrowserMultiFormatReader();
        controls = await reader.decodeFromVideoDevice(
          undefined,
          video.current!,
          (result, _error, c) => {
            if (result && !stopped) {
              stopped = true;
              c.stop();
              onCode(result.getText());
            }
          },
        );
        if (stopped) controls.stop();
      } catch (e: any) {
        setError(
          "No se pudo usar la cámara: " +
            e.message +
            ". Usa el lector o el buscador.",
        );
      }
    })();
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, []);
  return (
    <Modal open title="Escanear código de barras" onClose={onClose}>
      {error ? (
        <p className="form-error">{error}</p>
      ) : (
        <>
          <video ref={video} className="scanner-video" muted playsInline />
          <p>Centra el código en la cámara.</p>
        </>
      )}
    </Modal>
  );
}
