export function formatRD(n: number): string {
  return "RD$ " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const DR_PARTS = new Intl.DateTimeFormat("es-DO", { timeZone: "America/Santo_Domingo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** «Disponibilidad consultada el DD/MM a las HH:MM» (hora de Santo Domingo) o null si la fecha no es válida. */
export function availabilityStamp(iso: string): string | null {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const g = Object.fromEntries(DR_PARTS.formatToParts(t).map((x) => [x.type, x.value]));
  return `Disponibilidad consultada el ${g.day}/${g.month} a las ${g.hour}:${g.minute}`;
}
