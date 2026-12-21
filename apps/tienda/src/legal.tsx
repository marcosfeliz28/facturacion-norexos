/**
 * Espacios para los enlaces legales de la tienda (privacidad, términos y devoluciones).
 * Quedan SIN dirección hasta que Norexos 1 confirme los textos y dónde se publican; mientras
 * una entrada no tenga `href` no se muestra nada, para no enseñar enlaces rotos ni inventar políticas.
 */
export interface LegalLink { label: string; href: string }

export const LEGAL_LINKS: readonly LegalLink[] = [
  { label: "Privacidad", href: "" },
  { label: "Términos", href: "" },
  { label: "Devoluciones", href: "" },
];

export function LegalLinks({ links = LEGAL_LINKS, className }: { links?: readonly LegalLink[]; className?: string }) {
  const shown = links.filter((link) => link.href);
  if (!shown.length) return null;
  return <nav className={className ? `legal-links ${className}` : "legal-links"} aria-label="Información legal de la tienda">
    {shown.map((link) => <a key={link.label} href={link.href}>{link.label}</a>)}
  </nav>;
}
