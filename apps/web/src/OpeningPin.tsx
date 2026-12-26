import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { cashText } from "./cashLanguage";
import { useLanguage } from "./inicioLanguage";

// El servidor solo entrega el PIN a la cuenta designada; a las demás, null.
export function OpeningPin() {
  const language = useLanguage();
  const { data } = useQuery({
    queryKey: ["opening-pin"],
    queryFn: () => api<{ pin: string | null }>("/cash-sessions/opening-pin"),
    refetchInterval: 15000,
    gcTime: 0,
  });
  if (!data?.pin) return null;
  return (
    <details className="panel">
      <summary>{cashText("Ver PIN de apertura", language)}</summary>
      <h2>{data.pin}</h2>
      <p>
        {cashText(
          "Sirve una sola vez para abrir una caja con menos de lo dejado en el último cierre. Al usarse, cambia solo.",
          language,
        )}
      </p>
    </details>
  );
}
