from __future__ import annotations

from pathlib import Path
import csv
import hashlib

ROOT = Path(__file__).resolve().parent

PACKAGES = [
    ("LOTE_BEAUTY_CREATIONS_10_2026-11-29", "EVIDENCIA_BEAUTY_CREATIONS_10.csv"),
    ("LOTE_BEAUTY_CREATIONS_10B_2026-11-29", "EVIDENCIA_BEAUTY_CREATIONS_10B.csv"),
    ("LOTE_BEAUTY_CREATIONS_10C_2026-11-29", "EVIDENCIA_BEAUTY_CREATIONS_10C.csv"),
    ("LOTE_BEAUTY_CREATIONS_4D_2026-11-29", "EVIDENCIA_BEAUTY_CREATIONS_4D.csv"),
    ("LOTE_CUIDADO_CABELLO_PIEL_6_2026-11-29", "EVIDENCIA_CUIDADO_6.csv"),
    ("LOTE_DAVINES_10_2026-11-29", "EVIDENCIA_DAVINES_10.csv"),
    ("LOTE_RED_KEN_LOREAL_4_2026-11-29", "EVIDENCIA_REDKEN_LOREAL_4.csv"),
    ("LOTE_SUPLEMENTOS_2001_2010_2026-11-29", "EVIDENCIA_SUPLEMENTOS_2001_2010.csv"),
    ("LOTE_MEJORAS_MAQUILLAJE_4_2026-11-29", "EVIDENCIA_MEJORAS_MAQUILLAJE_4.csv"),
]


def first(row: dict[str, str], names: list[str]) -> str:
    for name in names:
        value = row.get(name, "").strip()
        if value:
            return value
    return ""


def normalize_sku(value: str) -> str:
    value = value.strip()
    return value if value.upper().startswith("INV-") else f"INV-{value}"


index_rows: list[dict[str, str]] = []
for package, evidence_name in PACKAGES:
    evidence_path = ROOT / package / evidence_name
    with evidence_path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            index_rows.append(
                {
                    "sku": normalize_sku(first(row, ["sku", "SKU"])),
                    "paquete": package,
                    "archivo_evidencia": f"{package}/{evidence_name}",
                    "nombre_catalogo": first(row, ["nombre_catalogo", "target"]),
                    "estado_identidad": first(row, ["estado_identidad", "coincidencia_identidad", "estado_tecnico"]),
                    "estado_portada": first(row, ["estado_portada", "aptitud_portada", "composicion"]),
                    "estado_uso_interno": first(row, ["estado_uso_interno", "uso_interno", "estado_tecnico", "estado_decision"]),
                    "archivo_original": first(row, ["archivo_original_seleccionado", "archivo_original", "archivo_local", "archivo_seleccionado"]),
                    "sha256_original": first(row, ["sha256_original", "sha256"]),
                    "reserva": first(row, ["discrepancia_o_reserva", "nota", "limitaciones", "reserva"]),
                }
            )

skus = [row["sku"] for row in index_rows]
if len(index_rows) != 68 or len(set(skus)) != 68:
    raise RuntimeError(f"Se esperaban 68 SKU únicos y se obtuvieron {len(index_rows)} filas / {len(set(skus))} únicos")

validated_originals = 0
for row in index_rows:
    recorded = row["archivo_original"].replace("\\", "/")
    recorded_hash = row["sha256_original"].upper()
    if not recorded or not recorded_hash:
        continue
    candidate = ROOT / row["paquete"] / recorded
    if not candidate.is_file():
        raise RuntimeError(f"Original no encontrado para {row['sku']}: {candidate}")
    actual_hash = hashlib.sha256(candidate.read_bytes()).hexdigest().upper()
    if actual_hash != recorded_hash:
        raise RuntimeError(f"SHA-256 no coincide para {row['sku']}: {candidate}")
    validated_originals += 1

old_index = ROOT / "INDICE_TRANSFERENCIA_64.csv"
if old_index.exists():
    old_index.unlink()
index_path = ROOT / "INDICE_TRANSFERENCIA_68.csv"
with index_path.open("w", encoding="utf-8-sig", newline="") as handle:
    writer = csv.DictWriter(handle, fieldnames=list(index_rows[0]))
    writer.writeheader()
    writer.writerows(sorted(index_rows, key=lambda row: row["sku"]))

manifest_rows = []
for path in sorted(ROOT.rglob("*")):
    if not path.is_file() or path.name == "MANIFIESTO_TRANSFERENCIA_SHA256.csv":
        continue
    relative = path.relative_to(ROOT).as_posix()
    manifest_rows.append(
        {
            "ruta": relative,
            "bytes": str(path.stat().st_size),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest().upper(),
        }
    )

manifest_path = ROOT / "MANIFIESTO_TRANSFERENCIA_SHA256.csv"
with manifest_path.open("w", encoding="utf-8-sig", newline="") as handle:
    writer = csv.DictWriter(handle, fieldnames=["ruta", "bytes", "sha256"])
    writer.writeheader()
    writer.writerows(manifest_rows)

print(f"Índice: {len(index_rows)} SKU únicos")
print(f"Originales validados contra evidencia: {validated_originals}")
print(f"Manifiesto: {len(manifest_rows)} archivos")
