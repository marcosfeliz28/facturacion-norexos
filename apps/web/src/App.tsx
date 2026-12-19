import { t, useLanguage, setLanguage } from "./inicioLanguage";
import { AppearanceControls } from "./AppearanceControls";
import {
  DeviceGate,
  useRealtime,
  registerTerminal,
  gvOnly,
  storedTerminalCredentials,
} from "./realtime";
import { applyTheme } from "./theme";
import { PageErrorBoundary } from "./PageErrorBoundary";
import { PasswordChangeFields } from "./PasswordChangeFields";
import {
  isCashierPasswordRole,
  passwordChangeError,
  friendlyPasswordChangeError,
  type PasswordPolicy,
} from "./passwordChange";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { watchTables } from "./mobileTables";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Boxes,
  Truck,
  Wallet,
  Users,
  Sparkles,
  ChartNoAxesCombined,
  Bell,
  Settings,
  Search,
  Sun,
  Moon,
  ChevronDown,
  LogOut,
  Menu,
  Wifi,
  WifiOff,
  RefreshCw,
  ArrowUpRight,
  Palette,
  ScanLine,
  Zap,
  Info,
  KeyRound,
  Dumbbell,
  Footprints,
  Brush,
  GraduationCap,
  Pill,
  Shirt,
} from "lucide-react";
import { Button, Badge, Modal, Loading } from "@fitstore/ui";
import { can } from "@fitstore/shared";
import {
  useStore,
  post,
  localDB,
  forgetSessionData,
  saveSession,
  refreshSession,
  syncSales,
  syncMerchandise,
  api,
  endSession,
  isNetworkError,
  sessionDeadline,
} from "./api";
import { retryDelayMs, retryMessage } from "./pendingSales";
import { Toasts, toast } from "./helpers";
import { inactivityWaits } from "./cartDraftPolicy";
import { keepDraftThrough } from "./cartDraft";
import { Dashboard } from "./Dashboard";
import { POS } from "./POS";
import { withTransition } from "./impacto";
import { IncentivesIcon, IncentivesPage } from "./Incentives";
import {
  AssistantIcon,
  AssistantPage,
  loadAssistantStatus,
} from "./AssistantPanel";
// Pantallas de oficina en archivos aparte (React.lazy): el primer ingreso
// descarga el armazón, Inicio y la Caja (POS) sin esperar Gestión, Mercancía,
// GV ni los reportes. Workbox precachea todos los .js (vite.config.ts,
// globPatterns), así que sin conexión también abren.
const Catalog = lazy(() => import("./Management").then((m) => ({ default: m.Catalog })));
const Inventory = lazy(() => import("./Management").then((m) => ({ default: m.Inventory })));
const Purchases = lazy(() => import("./Management").then((m) => ({ default: m.Purchases })));
const Expenses = lazy(() => import("./Management").then((m) => ({ default: m.Expenses })));
const Cash = lazy(() => import("./Management").then((m) => ({ default: m.Cash })));
const Customers = lazy(() => import("./Management").then((m) => ({ default: m.Customers })));
const Promotions = lazy(() => import("./Management").then((m) => ({ default: m.Promotions })));
const Reports = lazy(() => import("./Management").then((m) => ({ default: m.Reports })));
const Alerts = lazy(() => import("./Management").then((m) => ({ default: m.Alerts })));
const Configuration = lazy(() => import("./Management").then((m) => ({ default: m.Configuration })));
const StyleGuide = lazy(() => import("./Management").then((m) => ({ default: m.StyleGuide })));
const SalesHistory = lazy(() => import("./Management").then((m) => ({ default: m.SalesHistory })));
const Merchandise = lazy(() => import("./Merchandise").then((m) => ({ default: m.Merchandise })));
const Gv = lazy(() => import("./Gv").then((m) => ({ default: m.Gv })));
const MonthReport = lazy(() => import("./MonthReport").then((m) => ({ default: m.MonthReport })));
const VoidRequests = lazy(() => import("./VoidRequests").then((m) => ({ default: m.VoidRequests })));
const TransferReconciliation = lazy(() =>
  import("./TransferReconciliation").then((m) => ({ default: m.TransferReconciliation })),
);
const CourierPayouts = lazy(() => import("./CourierPayouts").then((m) => ({ default: m.CourierPayouts })));
const Demo = lazy(() => import("./Demo").then((m) => ({ default: m.Demo })));

const SHOW_DEMO_CREDENTIALS =
  import.meta.env.VITE_SHOW_DEMO_CREDENTIALS === "true";
// La guía es una herramienta interna de desarrollo, nunca una pantalla de tienda.
const SHOW_STYLE_GUIDE = import.meta.env.DEV;
// G12: el aviso de inactividad sale 60 s antes del cierre (o a la mitad del
// plazo si éste es menor de 2 minutos).
export const IDLE_WARNING_MS = 60000;
// Mismo corte que styles.css: por debajo, el menú lateral es un cajón.
const MOBILE_MENU = "(max-width: 780px)";
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const change = () => setMatches(list.matches);
    change();
    list.addEventListener("change", change);
    return () => list.removeEventListener("change", change);
  }, [query]);
  return matches;
}
function IdleWarning({
  deadline,
  onStay,
}: {
  deadline: number;
  onStay: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <Modal open onClose={onStay} title="¿Sigues ahí?">
      <p>
        Por inactividad, la sesión se cerrará en{" "}
        <strong aria-live="off">{seconds} s</strong>. Para seguir trabajando,
        pulsa el botón.
      </p>
      <Button onClick={onStay}>Seguir conectado</Button>
    </Modal>
  );
}
// G14: «Acerca de», con la versión, la nota de documento no fiscal y los
// avisos de licencia de lo que va dentro de la app (public/licencias.txt).
function About({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [notices, setNotices] = useState<string | null>(null);
  const load = async () => {
    if (notices) return;
    try {
      const response = await fetch("/licencias.txt", { cache: "no-cache" });
      if (!response.ok) throw new Error();
      setNotices(await response.text());
    } catch {
      setNotices("No se pudieron cargar los avisos. Revisa la conexión.");
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Acerca de Norexos" wide>
      <div className="about">
        <p>
          <strong>Versión {__NEXORA_VERSION__}</strong>
        </p>
        <p className="about-fiscal">
          <strong>Documento no fiscal.</strong> Los recibos, notas y reportes de
          Norexos son documentos internos y no sustituyen un comprobante fiscal
          (NCF/e-CF).
        </p>
        <h3>Privacidad</h3>
        <p className="about-privacy">
          Norexos guarda los datos de clientes que registra la tienda (nombre y,
          si se dan, teléfono, correo y cédula/RNC) sólo para sus ventas,
          garantías y créditos. Cada recibo lo recuerda en el pie.{" "}
          <a href="/privacidad.html" target="_blank" rel="noopener">
            Aviso de privacidad para clientes
          </a>
        </p>
        <p>
          Usa fuentes Inter y Plus Jakarta Sans (SIL Open Font License 1.1),
          íconos Lucide (ISC) y librerías de código abierto (MIT, ISC,
          Apache-2.0, 0BSD), cada una con su licencia.
        </p>
        <p>
          <a href="/licencias.txt" target="_blank" rel="noopener">
            Licencias de terceros (texto completo)
          </a>
        </p>
        <details onToggle={(e) => e.currentTarget.open && load()}>
          <summary>Ver las licencias aquí</summary>
          <pre className="about-licenses" tabIndex={0}>
            {notices ?? "Cargando…"}
          </pre>
        </details>
      </div>
    </Modal>
  );
}

const navigation = [
  {
    id: "merchandise",
    label: "Mercancía",
    icon: Truck,
    permission: "inventory:write",
  },
  {
    id: "dashboard",
    label: "Resumen",
    icon: LayoutDashboard,
    permission: "reports:read",
  },
  {
    id: "pos",
    label: "Punto de venta",
    icon: ShoppingBag,
    permission: "sale:write",
  },
  { id: "sales", label: "Ventas", icon: ScanLine, permission: "sale:write" },
  {
    id: "void-requests",
    label: "Solicitudes de anulación",
    icon: Bell,
    permission: "sale:write",
  },
  {
    id: "transfer-reconciliation",
    label: "Conciliar transferencias",
    icon: Wallet,
    permission: "*",
  },
  {
    id: "courier-payouts",
    label: "Envíos del mensajero",
    icon: Truck,
    permission: "*",
  },
  {
    id: "products",
    label: "Productos",
    icon: Package,
    permission: "catalog:read",
  },
  {
    id: "inventory",
    label: "Inventario",
    icon: Boxes,
    permission: "inventory:write",
  },
  {
    id: "purchases",
    label: "Compras",
    icon: Truck,
    permission: "purchase:write",
  },
  { id: "cash", label: "Caja", icon: Wallet, permission: "cash:write" },
  {
    id: "expenses",
    label: "Gastos",
    icon: ChartNoAxesCombined,
    permission: "expense:write",
  },
  {
    id: "customers",
    label: "Clientes",
    icon: Users,
    permission: "customers:write",
  },
  {
    id: "promotions",
    label: "Promociones",
    icon: Sparkles,
    permission: "promotions:write",
  },
  {
    id: "reports",
    label: "Reportes",
    icon: ChartNoAxesCombined,
    permission: "reports:read",
  },
  { id: "alerts", label: "Alertas", icon: Bell, permission: "alerts:write" },
  {
    id: "incentives",
    label: "Incentivos",
    icon: IncentivesIcon,
    permission: "sale:manage",
  },
  { id: "gv", label: "GV Makeup Studio", icon: Brush, permission: "gv:read" },
  // Visible solo si la API tiene la llave de IA y la persona puede usarla.
  {
    id: "assistant",
    label: "Preguntar a Norexos",
    icon: AssistantIcon,
    permission: "authenticated",
  },
];
// Caras del cubo de la entrada: lo que venden Grupo MacGen y GV Makeup
// Studio, por grupo (dueña, 23-oct).
const LOGIN_CUBE = [
  {
    face: "front",
    icon: Pill,
    title: "Suplementos",
    items: "Proteínas · Creatinas · Vitaminas",
  },
  {
    face: "right",
    icon: Shirt,
    title: "Fajas",
    items: "Corsets · Chalecos · Cinturillas",
  },
  {
    face: "back",
    icon: Footprints,
    title: "Tenis y ropa",
    items: "Tenis · Ropa deportiva",
  },
  {
    face: "left",
    icon: Dumbbell,
    title: "Accesorios",
    items: "Accesorios de gym",
  },
  {
    face: "top",
    icon: Brush,
    title: "Maquillaje",
    items: "Bases · Correctores · Brochas",
    gv: true,
  },
  {
    face: "bottom",
    icon: GraduationCap,
    title: "GV Makeup Studio",
    items: "Cursos · Servicios · Productos",
    gv: true,
  },
];

function Login() {
  const [login, setLogin] = useState(""),
    [password, setPassword] = useState(""),
    [showPassword, setShowPassword] = useState(false),
    [changeRequired, setChangeRequired] = useState(false),
    [passwordPolicy, setPasswordPolicy] = useState<PasswordPolicy>("strong"),
    [newPassword, setNewPassword] = useState(""),
    [confirmPassword, setConfirmPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="login-page">
      <div className="login-art">
        <div className="brand">
          <div className="brand-icon">
            n<span>•</span>
          </div>
          <span>Norexos</span>
        </div>
        <div>
          <span className="eyebrow light">GRUPO MACGEN · GV MAKEUP STUDIO</span>
          <h1>
            Fitness y belleza.
            <br />
            Todo bajo control.
          </h1>
          <p>
            Suplementos, fajas, tenis y maquillaje de Grupo MacGen, y los cursos
            y servicios de GV Makeup Studio, en un solo sistema.
          </p>
          <div className="login-stats">
            <span>
              <Zap />
              Vende en segundos
            </span>
            <span>
              <Boxes />
              Inventario al día
            </span>
            <span>
              <Sparkles />
              Decide con claridad
            </span>
          </div>
        </div>
        <small>Hecho para una tienda con energía.</small>
        {/* Escena 3D decorativa (solo CSS): piso en perspectiva y cubo. */}
        <div className="login-scene" aria-hidden="true">
          <div className="scene-floor" />
          <div className="scene-orbit one" />
          <div className="scene-orbit two" />
          <div className="scene-cube">
            {LOGIN_CUBE.map(({ face, icon: Icon, title, items, gv }) => (
              <span key={face} className={"face " + face + (gv ? " gv" : "")}>
                <Icon />
                <strong>{title}</strong>
                <small>{items}</small>
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="login-form-panel">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const normalizedLogin = login.trim();
            if (!normalizedLogin) {
              setError("Escribe tu usuario o correo.");
              return;
            }
            if (changeRequired) {
              const validation = passwordChangeError(
                newPassword,
                confirmPassword,
                password,
                "required",
                passwordPolicy,
              );
              if (validation) {
                setError(validation);
                return;
              }
            }
            setBusy(true);
            setError("");
            try {
              if (!changeRequired) {
                const terminal = storedTerminalCredentials();
                const data = await post("/auth/login", {
                  login: normalizedLogin,
                  password,
                  ...(terminal ? { terminal } : {}),
                });
                if (data.requiresPasswordChange) {
                  setPasswordPolicy(
                    data.passwordPolicy === "cashier-six-digits"
                      ? "cashier-six-digits"
                      : "strong",
                  );
                  setChangeRequired(true);
                  setError("");
                  return;
                }
                await saveSession(data.user, data.accessToken);
              } else {
                const terminal = storedTerminalCredentials();
                const data = await post("/auth/change-password", {
                  login: normalizedLogin,
                  currentPassword: password,
                  newPassword,
                  confirmPassword,
                  ...(terminal ? { terminal } : {}),
                });
                await saveSession(data.user, data.accessToken);
              }
            } catch (e: any) {
              setError(
                changeRequired
                  ? friendlyPasswordChangeError(e, "required", passwordPolicy)
                  : e.message,
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <span className="eyebrow">BIENVENIDA · MACGEN & GV</span>
          <h2>
            {changeRequired
              ? "Actualiza tu contraseña."
              : "Un nuevo día para crecer."}
          </h2>
          <p>
            {changeRequired
              ? "Por seguridad, crea una contraseña nueva para continuar."
              : "Inicia sesión para entrar a tu tienda."}
          </p>
          <label className="field">
            <span>Usuario</span>
            <input
              type="text"
              autoComplete="username"
              required
              placeholder="Tu usuario o correo"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
            />
            <small className="login-hint">
              Tu usuario te lo da quien administra la tienda.
            </small>
          </label>
          <label className="field">
            <span>{changeRequired ? "Contraseña temporal" : "Contraseña"}</span>
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              placeholder="Tu contraseña"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {/* 05-B11: ver lo que se escribe, útil con el teclado del celular. */}
          <button
            type="button"
            className="link-button show-password"
            aria-pressed={showPassword}
            onClick={() => setShowPassword(!showPassword)}
          >
            Mostrar contraseña
          </button>
          {changeRequired && (
            <PasswordChangeFields
              password={newPassword}
              confirmation={confirmPassword}
              onPassword={setNewPassword}
              onConfirmation={setConfirmPassword}
              policy={passwordPolicy}
            />
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button className="full-width" disabled={busy}>
            {busy
              ? "Procesando…"
              : changeRequired
                ? "Guardar contraseña y entrar"
                : "Entrar a mi tienda"}
            <ArrowUpRight size={18} />
          </Button>
          {SHOW_DEMO_CREDENTIALS && (
            <div className="demo-note">
              <Badge tone="violet">Demostración</Badge>
              <p>
                Cuenta: admin@fitstore.demo
                <br />
                Contraseña: FitStore-Demo-2026!
              </p>
              <small>Datos ficticios · comprobantes internos no fiscales</small>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

// «Cambiar mi contraseña» desde el menú de la cuenta, para cualquier usuario.
// Mismas reglas que el cambio obligatorio; el servidor exige la contraseña
// actual, cierra las demás sesiones y deja este equipo dentro.
function ChangeOwnPassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState(""),
    [newPassword, setNewPassword] = useState(""),
    [confirmPassword, setConfirmPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const user = useStore((s) => s.user);
  const role = user?.role;
  const policy =
    (user as (typeof user & { passwordPolicy?: PasswordPolicy }) | null)
      ?.passwordPolicy ??
    (isCashierPasswordRole(role) ? "cashier-six-digits" : "strong");
  return (
    <Modal open onClose={onClose} title="Cambiar mi contraseña">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const validation = passwordChangeError(
            newPassword,
            confirmPassword,
            current,
            "voluntary",
            policy,
          );
          if (validation) {
            setError(validation);
            return;
          }
          setBusy(true);
          setError("");
          try {
            const data = await post("/auth/password", {
              currentPassword: current,
              newPassword,
              confirmPassword,
            });
            await saveSession(data.user, data.accessToken);
            toast(
              "Tu contraseña se cambió. Se cerraron tus otras sesiones abiertas.",
            );
            onClose();
          } catch (e) {
            setError(friendlyPasswordChangeError(e, "voluntary", policy));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field">
          <span>Contraseña actual</span>
          <input
            type="password"
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="text"
            required
            maxLength={128}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
        <PasswordChangeFields
          password={newPassword}
          confirmation={confirmPassword}
          onPassword={setNewPassword}
          onConfirmation={setConfirmPassword}
          policy={policy}
          intro="Elige una contraseña nueva y personal; no la compartas. Al guardar se cierran tus otras sesiones abiertas; en este equipo sigues dentro."
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-footer">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={busy}>
            {busy ? "Guardando…" : "Guardar contraseña"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Shell() {
  const language = useLanguage();
  const { user, online, theme, toggleTheme, setOnline } = useStore();
  const alertBell = useQuery({
    queryKey: ["alert-bell"],
    queryFn: () => api<any[]>("/alerts?status=new"),
    enabled: !!user && online && can(user.permissions, "alerts:write"),
  });
  const assistant = useQuery({
    queryKey: ["assistant-status"],
    queryFn: loadAssistantStatus,
    enabled: !!user && online,
    staleTime: 60_000,
  });
  const alertCount =
    alertBell.data?.filter((a) => a.status === "new").length ?? 0;
  const tablesOff = useRef<() => void>(undefined);
  const mainRef = useCallback((el: HTMLElement | null) => {
    tablesOff.current?.();
    tablesOff.current = el ? watchTables(el) : undefined;
  }, []);
  const [ready, setReady] = useState(false),
    [page, setPage] = useState(location.hash.slice(1) || "dashboard"),
    [menu, setMenu] = useState(false),
    [commands, setCommands] = useState(false),
    [commandQuery, setCommandQuery] = useState(""),
    [help, setHelp] = useState(false),
    [syncing, setSyncing] = useState(false),
    [pending, setPending] = useState(0),
    [account, setAccount] = useState(false),
    [switchUser, setSwitchUser] = useState(false),
    [staff, setStaff] = useState<any[]>([]),
    [switchId, setSwitchId] = useState(""),
    [pin, setPin] = useState(""),
    [idleDeadline, setIdleDeadline] = useState<number | null>(null),
    [about, setAbout] = useState(false),
    [ownPassword, setOwnPassword] = useState(false);
  const client = useQueryClient();
  const mobile = useMediaQuery(MOBILE_MENU);
  const modalKeyEvents = useRef(new WeakSet<KeyboardEvent>());
  const menuWasOpen = useRef(false);
  const accountButton = useRef<HTMLButtonElement>(null);
  const accountPanel = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null),
    sidebar = useRef<HTMLElement>(null),
    stayActive = useRef(() => {});
  const allowed = navigation.filter((n) =>
    n.id === "assistant"
      ? !!assistant.data?.enabled && assistant.data.canUse
      : user && can(user.permissions, n.permission),
  );
  useRealtime();
  const go = (id: string) =>
    withTransition(
      () => {
        location.hash = id;
        setPage(id);
        setMenu(false);
        setCommands(false);
      },
      id === "pos" || page === "pos",
    );
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  // Snapshot in capture phase: Radix can remove the dialog before window bubbling.
  useEffect(() => {
    const rememberModalEvent = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][data-state="open"]'))
        modalKeyEvents.current.add(event);
    };
    window.addEventListener("keydown", rememberModalEvent, true);
    return () => window.removeEventListener("keydown", rememberModalEvent, true);
  }, []);
  useEffect(() => {
    if (!account) return;
    accountPanel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const closeAccount = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || modalKeyEvents.current.has(event) || document.querySelector('[role="dialog"][data-state="open"]')) return;
      setAccount(false);
      accountButton.current?.focus();
    };
    window.addEventListener("keydown", closeAccount);
    return () => window.removeEventListener("keydown", closeAccount);
  }, [account]);
  useEffect(() => {
    if (!mobile || !menu) return;
    const containTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || modalKeyEvents.current.has(event) || document.querySelector('[role="dialog"][data-state="open"]')) return;
      const controls = Array.from(sidebar.current?.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]',
      ) ?? []).filter((element) => element.getClientRects().length > 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || !sidebar.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !sidebar.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    window.addEventListener("keydown", containTab);
    return () => window.removeEventListener("keydown", containTab);
  }, [mobile, menu]);
  // G12: al abrir el menú en celular, el foco entra en él.
  useEffect(() => {
    if (mobile && menu) {
      menuWasOpen.current = true;
      sidebar.current?.querySelector<HTMLElement>(".nav-item")?.focus();
    } else if (menuWasOpen.current) {
      menuWasOpen.current = false;
      // Restore after React removes inert from the main shell.
      menuButton.current?.focus();
    }
  }, [mobile, menu]);
  useEffect(() => {
    (async () => {
      const saved = await localDB.cache.get("session").catch(() => undefined);
      const valid = saved?.data?.expiresAt > Date.now();
      try {
        // La sesión de este equipo venció por inactividad (o no se pudo
        // cerrar en el servidor): se pide la contraseña aunque la cookie de
        // renovación siga viva (R9-offline-5).
        if (saved && !valid) {
          await endSession();
          return;
        }
        await refreshSession();
        // Abrir o recargar la aplicación es actividad.
        const current = useStore.getState().user;
        if (current)
          await localDB.cache.update("session", {
            "data.expiresAt": sessionDeadline(current),
          });
      } catch (e) {
        // Sin red, o sin internet con la red local activa (navigator.onLine
        // sigue en true), se entra con la sesión guardada. Si el servidor
        // rechaza la sesión, se pide la contraseña (R9-offline-1).
        if (isNetworkError(e) && valid)
          useStore.getState().setSession(saved!.data.user, null);
      } finally {
        setReady(true);
      }
    })();
    const hash = () => setPage(location.hash.slice(1) || "dashboard");
    const connected = () => setOnline(true),
      disconnected = () => setOnline(false);
    window.addEventListener("hashchange", hash);
    window.addEventListener("online", connected);
    window.addEventListener("offline", disconnected);
    return () => {
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("online", connected);
      window.removeEventListener("offline", disconnected);
    };
  }, [setOnline]);
  // Sin internet pero con la red local activa nunca llega el evento «online»:
  // mientras la caja esté sin conexión se prueba el servidor cada 5 s
  // (R9-offline-1).
  useEffect(() => {
    if (online) return;
    const timer = setInterval(async () => {
      if (!navigator.onLine) return;
      try {
        const response = await fetch("/api/health", {
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        });
        if (response.ok) setOnline(true);
      } catch {
        /* Sigue sin conexión. */
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [online, setOnline]);
  useEffect(() => {
    // El hash puede traer parámetros (month-report?from=…&to=…): se compara solo la pantalla.
    const pantalla = page.split("?")[0];
    if (
      user &&
      !allowed.some((n) => n.id === pantalla) &&
      // GV-02: Configuración sólo para quien la ve en el menú.
      !(pantalla === "settings" && can(user.permissions, "sale:manage")) &&
      // El desglose del mes se abre desde el panel anual; lo ve quien tiene reportes.
      !(pantalla === "month-report" && can(user.permissions, "reports:read")) &&
      !(page === "styles" && SHOW_STYLE_GUIDE) &&
      // Demostración (datos de ejemplo) solo para el administrador.
      !(page === "demo" && can(user.permissions, "*"))
    )
      go(allowed[0]?.id || "products");
  }, [user, page]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const update = async () => {
      const count = await localDB.sales.where("userId").equals(user.id).count();
      if (!cancelled) setPending(count);
    };
    update();
    const timer = setInterval(update, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user]);
  // N-M3: ante un error transitorio del servidor («retry») las ventas siguen
  // pendientes y se reenvían solas, con espera creciente y el mismo UUID.
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retryAttempt = useRef(0);
  const latestSynchronize = useRef<() => Promise<void>>(async () => undefined);
  const scheduleRetry = () => {
    clearTimeout(retryTimer.current);
    retryTimer.current = setTimeout(
      () => latestSynchronize.current(),
      retryDelayMs(retryAttempt.current++),
    );
  };
  useEffect(() => () => clearTimeout(retryTimer.current), []);
  const synchronize = async () => {
    if (syncing || !online) return;
    setSyncing(true);
    try {
      if (!gvOnly(useStore.getState().user?.permissions))
        await registerTerminal();
      await syncMerchandise();
      const result = await syncSales();
      if (result.synced) toast(`${result.synced} ventas sincronizadas.`);
      if (result.conflicts)
        toast(`${result.conflicts} ventas requieren revisión en Caja.`, true);
      if (result.retry) {
        toast(retryMessage(result.retry), true);
        scheduleRetry();
      } else retryAttempt.current = 0;
      await client.invalidateQueries();
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setSyncing(false);
    }
  };
  latestSynchronize.current = synchronize;
  useEffect(() => {
    if (user && online) synchronize();
  }, [user?.id, online]);
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      // Con Bloq Mayús o Mayús llega «K».
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommands(true);
      }
      if (e.key === "Escape" && !modalKeyEvents.current.has(e) && !document.querySelector('[role="dialog"][data-state="open"]')) {
        setCommands(false);
        setMenu(false);
        // El foco vuelve al botón que abrió el menú (G12).
        if (sidebar.current?.contains(document.activeElement))
          menuButton.current?.focus();
      }
      // Atajos del sistema anterior: F9 Entrada de mercancía, F7 Etiquetas,
      // F10 Precios (F2, F4, F8 y F12 son de la caja).
      const target = (
        { F9: "merchandise", F7: "products", F10: "products" } as Record<
          string,
          string
        >
      )[e.key];
      const page = navigation.find((n) => n.id === target);
      const current = useStore.getState().user;
      if (page && current && can(current.permissions, page.permission)) {
        e.preventDefault();
        location.hash = page.id;
        setPage(page.id);
        setMenu(false);
        setCommands(false);
        if (e.key === "F7")
          toast("Busca el producto y pulsa su botón de etiquetas.");
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);
  useEffect(() => {
    if (!user) return;
    const timeout = (user.sessionTimeoutMinutes ?? 30) * 60000;
    const warnBefore = Math.min(IDLE_WARNING_MS, timeout / 2);
    let last = Date.now(),
      // 05-N2: la última vez que una persona tocó la pantalla. `last` también
      // se alarga cuando hay trabajo sin terminar; éste, no.
      touched = Date.now(),
      closing = false,
      checking = false;
    const extend = () => {
      last = Date.now();
      setIdleDeadline(null);
      localDB.cache.update("session", { "data.expiresAt": last + timeout });
    };
    const active = () => {
      touched = Date.now();
      extend();
    };
    stayActive.current = active;
    // 05-A3: con artículos en el carrito o ventas sin sincronizar en este
    // equipo, la inactividad espera. Sin internet, cerrarla dejaba a la cajera
    // sin poder entrar ni vender y perdía el carrito. 05-N2: con tope; un
    // carrito olvidado ya no deja la sesión abierta toda la noche (sólo la cola
    // sin enviar y sin conexión espera sin límite).
    const holdsWork = async () => {
      const cartItems = useStore.getState().cart.length;
      const pendingSales = await localDB.sales
        .where("userId")
        .equals(user.id)
        .filter((sale) => sale.status === "pending")
        .count()
        .catch(() => 0);
      return inactivityWaits({
        cartItems,
        pendingSales,
        online: useStore.getState().online,
        untouchedMs: Date.now() - touched,
        timeoutMs: timeout,
      });
    };
    const check = async () => {
      if (closing || checking || Date.now() - last <= timeout - warnBefore)
        return;
      checking = true;
      try {
        if (await holdsWork()) {
          extend();
          return;
        }
        // Otra pestaña de este equipo pudo tener actividad: el plazo guardado
        // es el de todo el equipo.
        const saved = await localDB.cache.get("session").catch(() => undefined);
        const shared = Number(saved?.data?.expiresAt) - timeout;
        if (shared > last) last = shared;
        const idle = Date.now() - last;
        if (idle <= timeout - warnBefore) {
          setIdleDeadline(null);
          return;
        }
        // G12: aviso previo con «Seguir conectado» antes de cerrar.
        if (idle <= timeout) {
          setIdleDeadline(last + timeout);
          return;
        }
        // Antes sólo se borraba el estado del navegador: la cookie y la
        // sesión del servidor seguían vivas y al recargar volvía a entrar el
        // usuario anterior (R9-offline-5).
        closing = true;
        setIdleDeadline(null);
        // 05-N2: el carrito a medias no se pierde al bloquear la pantalla.
        await keepDraftThrough(endSession);
        client.clear();
        toast("Sesión cerrada por inactividad.");
      } finally {
        checking = false;
      }
    };
    const interval = setInterval(check, 5000);
    window.addEventListener("pointerdown", active);
    window.addEventListener("keydown", active);
    return () => {
      clearInterval(interval);
      setIdleDeadline(null);
      window.removeEventListener("pointerdown", active);
      window.removeEventListener("keydown", active);
    };
  }, [user?.id]);
  // Gestión (Caja y turnos, Inventario…) se pide en segundo plano tras entrar,
  // para que abrir esas pantallas no espere la descarga.
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => void import("./Management").catch(() => {}), 2000);
    return () => clearTimeout(timer);
  }, [user?.id]);
  if (!ready) return <Loading />;
  if (!user) return <Login />;
  const current = navigation.find((n) => n.id === page);
  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("");
  const pages: Record<string, React.ReactNode> = {
    dashboard: <Dashboard go={go} />,
    "month-report": <MonthReport go={go} />,
    pos: <POS go={go} />,
    products: <Catalog />,
    inventory: <Inventory />,
    purchases: <Purchases />,
    cash: <Cash />,
    expenses: <Expenses />,
    customers: <Customers />,
    promotions: <Promotions />,
    reports: <Reports />,
    alerts: <Alerts go={go} />,
    settings: <Configuration />,
    ...(SHOW_STYLE_GUIDE ? { styles: <StyleGuide /> } : {}),
    sales: <SalesHistory />,
    "void-requests": <VoidRequests />,
    "transfer-reconciliation": <TransferReconciliation />,
    "courier-payouts": <CourierPayouts />,
    merchandise: <Merchandise />,
    incentives: <IncentivesPage />,
    gv: <Gv />,
    assistant: <AssistantPage remaining={assistant.data?.remaining} />,
    ...(can(user.permissions, "*") ? { demo: <Demo /> } : {}),
  };
  return (
    <div className={`app-shell ${page === "pos" ? "pos-shell" : ""}`}>
      {menu && (
        <button
          className="sidebar-backdrop"
          aria-label={t("Cerrar menú")}
          onClick={() => {
            setMenu(false);
            menuButton.current?.focus();
          }}
        />
      )}
      {can(user.permissions, "inventory:write") &&
        user.role !== "seller" &&
        page !== "merchandise" &&
        page !== "pos" && (
          <nav className="goods-mobile-bar" inert={mobile && menu}>
            <Button onClick={() => go("merchandise")}>
              <Truck size={24} /> {t("Mercancía")}
            </Button>
          </nav>
        )}
      {/* G12: en celular, el menú cerrado queda fuera del orden de tabulación
          y del lector de pantalla. */}
      <aside
        lang={language}
        ref={sidebar}
        id="main-navigation"
        className={`sidebar ${menu ? "open" : ""}`}
        inert={mobile && !menu}
        aria-hidden={mobile && !menu ? true : undefined}
      >
        <a className="brand" href="#dashboard">
          <div className="brand-icon" aria-hidden="true">
            n<span>•</span>
          </div>
          <span>Norexos</span>
        </a>
        <div className="store-switch">
          <div className="store-avatar">
            <ShoppingBag size={18} />
          </div>
          <div>
            <strong>{t("Tienda principal")}</strong>
            <small>{t("República Dominicana")}</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <div className="nav-caption">{t("TU NEGOCIO")}</div>
        <nav>
          {allowed.map((n) => (
            <button
              key={n.id}
              aria-label={t(n.label)}
              className={`nav-item ${page === n.id ? "active" : ""}`}
              onClick={() => go(n.id)}
            >
              <n.icon size={19} />
              <span>{t(n.label)}</span>
              {page === n.id && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-symbol">✦</div>
            <strong>{t("Ayuda para trabajar")}</strong>
            <p>
              {t("Consulta los pasos de venta")}
              <br />{t("y los atajos de tu caja.")}
            </p>
            <button onClick={() => setHelp(true)}>
              {t("Ver ayuda")} <ArrowUpRight size={15} />
            </button>
          </div>
          {can(user.permissions, "sale:manage") && (
            <button
              className={`nav-item ${page === "settings" ? "active" : ""}`}
              onClick={() => go("settings")}
            >
              <Settings size={19} />
              {t("Configuración")}
            </button>
          )}
          <button
            className="nav-item"
            onClick={() => {
              setAbout(true);
              setMenu(false);
            }}
          >
            <Info size={19} />
            {t("Acerca de")}
          </button>
          {SHOW_STYLE_GUIDE && (
            <button className="nav-item" onClick={() => go("styles")}>
              <Palette size={19} />
              {t("Guía de estilos")}
            </button>
          )}
        </div>
      </aside>
      <div className="main-shell" inert={mobile && menu}>
        {page === "dashboard" && <div className="fusion-preferences" lang={language}>
          <label>{language === "en" ? "Language" : "Idioma"} <select aria-label={language === "en" ? "Interface language" : "Idioma de la interfaz"} value={language} onChange={(e) => setLanguage(e.target.value === "en" ? "en" : "es")}><option value="es">Español</option><option value="en">English</option></select></label>
          {page === "dashboard" && <AppearanceControls language={language} />}
          <small role="status">{language === "en" ? "English covers Overview and main navigation. Other pages, store data and server messages retain their original language." : "Traducción disponible: Inicio y navegación principal. Las demás pantallas, datos de tienda y mensajes del servidor conservan su idioma original."}</small>
        </div>}
        <header className="topbar" lang={language}>
          <div className="topbar-left">
            <button
              ref={menuButton}
              className="icon-button mobile-menu"
              aria-expanded={mobile ? menu : undefined}
              aria-controls="main-navigation"
              onClick={() => setMenu(true)}
              aria-label={t("Abrir menú")}
            >
              <Menu />
            </button>
            <span className="breadcrumb">
              <span className="breadcrumb-parent">
                {t("Mi tienda")} <span>/</span>
              </span>
              <strong>
                {(current?.label ? t(current.label) : "") ||
                  (page.split("?")[0] === "month-report"
                    ? (language === "en" ? "Monthly report" : "Informe mensual")
                    : page === "styles"
                    ? t("Guía de estilos")
                    : page === "demo"
                      ? t("Demostración")
                      : t("Configuración"))}
              </strong>
            </span>
          </div>
          <div className="topbar-right">
            <button className="global-search" onClick={() => setCommands(true)}>
              <Search size={17} />
              <span>{t("Buscar en Norexos")}</span>
              <kbd>⌘ K</kbd>
            </button>
            <button
              className={`connection ${online ? "" : "offline"}`}
              onClick={synchronize}
              title={
                pending
                  ? `${pending} ${language === "en" ? "pending sales" : "ventas pendientes"}`
                  : online
                    ? t("Conectado")
                    : t("Sin conexión")
              }
            >
              {syncing ? (
                <RefreshCw size={15} className="spin" />
              ) : online ? (
                <Wifi size={15} />
              ) : (
                <WifiOff size={15} />
              )}
              <span>
                {syncing
                  ? t("Sincronizando")
                  : t(online ? "En línea" : "Sin conexión")}
                {pending ? ` · ${pending}` : ""}
              </span>
            </button>
            <button
              className="icon-button"
              onClick={() =>
                withTransition(() => {
                  toggleTheme();
                  applyTheme(useStore.getState().theme);
                })
              }
              aria-label={
                theme === "light" ? t("Activar modo oscuro") : t("Activar modo claro")
              }
            >
              {theme === "light" ? <Moon size={19} /> : <Sun size={19} />}
            </button>
            {can(user.permissions, "alerts:write") && (
              <button
                className="icon-button notification-bell"
                onClick={() => go("alerts")}
                aria-label={`${language === "en" ? "View alerts" : "Ver alertas"}${alertCount ? ": " + alertCount + (language === "en" ? " new" : " nuevas") : ""}`}
              >
                <Bell size={20} />
                {alertCount > 0 && <i title={`${alertCount} ${language === "en" ? "new alerts" : "alertas nuevas"}`} />}
              </button>
            )}
            <div className="topbar-separator" />
            <button ref={accountButton} className="account" aria-expanded={account} aria-controls="account-actions" onClick={() => setAccount(!account)}>
              <span className="avatar">{initials}</span>
              <div>
                <strong>{user.name}</strong>
                <small>
                  {{
                    admin: t("Administradora"),
                    manager: t("Gerente"),
                    seller: t("Vendedora"),
                    warehouse: t("Almacén"),
                  }[user.role] || user.role}
                </small>
              </div>
              <ChevronDown size={15} />
            </button>
            {account && (
              <div ref={accountPanel} id="account-actions" className="account-menu">
                {can(user.permissions, "sale:write") && (
                  <button
                    onClick={async () => {
                      // 05-B13: sin conexión la lista no llega; antes no se
                      // veía nada.
                      try {
                        setStaff(await api("/staff"));
                        setSwitchUser(true);
                      } catch (e) {
                        toast(
                          isNetworkError(e)
                            ? "Necesitas conexión para cambiar de vendedor."
                            : (e as Error).message,
                          true,
                        );
                      } finally {
                        setAccount(false);
                      }
                    }}
                  >
                    {t("Cambiar de usuario con PIN")}
                  </button>
                )}
                <button
                  onClick={() => {
                    setOwnPassword(true);
                    setAccount(false);
                  }}
                >
                  <KeyRound size={16} />
                  {t("Cambiar mi contraseña")}
                </button>
                <button
                  onClick={async () => {
                    // La cola local permanece hasta que su dueño vuelva a
                    // entrar. Sin conexión, la sesión queda vencida en este
                    // equipo (R9-offline-5).
                    try {
                      await endSession();
                    } catch {
                      // Si falla borrar la copia local (IndexedDB), la sesión
                      // igual se cierra en este equipo y vuelve al ingreso.
                      useStore.getState().clearSession();
                      toast(t("Se cerró la sesión, pero no se pudo borrar la copia local de este equipo."), true);
                    } finally {
                      client.clear();
                      setAccount(false);
                    }
                  }}
                >
                  <LogOut size={16} />
                  {t("Cerrar sesión")}
                </button>
              </div>
            )}
          </div>
        </header>
        <main
          ref={mainRef}
          className={`main-content ${page === "pos" ? "pos-content" : ""}`}
        >
          <DeviceGate />
          <PageErrorBoundary
            key={page.split("?")[0]}
            page={page}
            onRetry={() => void client.resetQueries()}
          >
            <Suspense fallback={<Loading />}>
              {pages[page.split("?")[0]] || <Dashboard go={go} />}
            </Suspense>
          </PageErrorBoundary>
        </main>
        <footer className="app-footer" lang={language}>
          <span>{t("Norexos · Tu negocio, en movimiento.")}</span>
          <span>{t("RD$ · ITBIS incluido · Documento interno")}</span>
        </footer>
      </div>
      <Modal
        open={commands}
        onClose={() => setCommands(false)}
        title={t("¿A dónde quieres ir?")}
      >
        <label className="field">
          <input
            autoFocus
            aria-label={t("Buscar pantalla")}
            placeholder={t("Buscar pantalla…")}
            value={commandQuery}
            onChange={(e) => setCommandQuery(e.target.value)}
          />
        </label>
        <div className="command-list">
          {allowed
            .filter((n) =>
              n.label.toLowerCase().includes(commandQuery.toLowerCase()) ||
              t(n.label).toLowerCase().includes(commandQuery.toLowerCase()),
            )
            .map((n) => (
              <button onClick={() => go(n.id)} key={n.id}>
                <n.icon size={20} />
                {t(n.label)}
                <ArrowUpRight size={16} />
              </button>
            ))}
        </div>
      </Modal>
      <Modal
        open={help}
        onClose={() => setHelp(false)}
        title="Tu tienda, en movimiento"
      >
        <p>
          Abre tu caja, busca un producto en Punto de venta y agrega sus
          variantes. Cobrar permite combinar efectivo, tarjeta y transferencia.
        </p>
        <div className="shortcut-list">
          <span>
            <kbd>F2</kbd> Buscar producto
          </span>
          <span>
            <kbd>F4</kbd> Elegir cliente
          </span>
          <span>
            <kbd>F8</kbd> Poner venta en espera
          </span>
          <span>
            <kbd>F12</kbd> Cobrar
          </span>
          <span>
            <kbd>F9</kbd> Entrada de mercancía
          </span>
          <span>
            <kbd>F7</kbd> Etiquetas
          </span>
          <span>
            <kbd>F10</kbd> Precios
          </span>
          <span>
            <kbd>Ctrl + K</kbd> Cambiar pantalla
          </span>
        </div>
        <p>
          Si tu tienda permite ventas sin internet, quedan pendientes en este
          dispositivo. No borres sus datos ni cambies de equipo hasta reconectar
          y sincronizar. Si aparece un conflicto, avisa a gerencia y revisa
          Caja.
        </p>
        <Button
          onClick={() => {
            go("pos");
            setHelp(false);
          }}
        >
          Ir al punto de venta
        </Button>
      </Modal>
      <About open={about} onClose={() => setAbout(false)} />
      {ownPassword && (
        <ChangeOwnPassword onClose={() => setOwnPassword(false)} />
      )}
      {idleDeadline !== null && (
        <IdleWarning
          deadline={idleDeadline}
          onStay={() => stayActive.current()}
        />
      )}
      <Modal
        open={switchUser}
        onClose={() => setSwitchUser(false)}
        title="Cambiar de usuario"
      >
        <p className="modal-intro">
          Entras con la sesión y la caja de esa persona: cada usuario vende solo
          en su propia caja. Si no tiene una abierta, debe abrir la suya.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              // GV-01: una cuenta sólo de GV no hereda datos de Macgen de este
              // equipo. Con ventas o entradas sin enviar no se cambia.
              const toGv =
                staff.find((s) => s.id === switchId)?.role?.name === "gv";
              if (
                toGv &&
                ((await localDB.sales.count()) ||
                  (await localDB.merchandise.count()))
              ) {
                toast(
                  "Hay ventas o entradas de mercancía sin enviar en este equipo: sincronízalas antes de pasar a GV.",
                  true,
                );
                return;
              }
              const result = await post("/auth/pin", {
                userId: switchId,
                pin,
              });
              // 05-M1: el carrito de quien sale queda guardado a su nombre
              // (cartDraft.ts) y la nueva persona ve el suyo.
              client.clear();
              if (!can(result.user.permissions, "catalog:read"))
                await forgetSessionData();
              await saveSession(result.user, result.accessToken);
              setSwitchUser(false);
              setPin("");
            } catch (e: any) {
              toast(e.message, true);
            }
          }}
        >
          <label className="field">
            <span>Usuario</span>
            <select
              required
              value={switchId}
              onChange={(e) => setSwitchId(e.target.value)}
            >
              <option value="">Seleccionar…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>PIN</span>
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4,6}"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>
          <Button>Entrar</Button>
        </form>
      </Modal>
    </div>
  );
}
// Los avisos quedan fuera de las pantallas, en el mismo lugar con y sin
// sesión: así «Sesión cerrada por inactividad» sigue a la vista en el inicio
// de sesión (R9-offline-5).
export function App() {
  return (
    <>
      <Shell />
      <Toasts />
    </>
  );
}
