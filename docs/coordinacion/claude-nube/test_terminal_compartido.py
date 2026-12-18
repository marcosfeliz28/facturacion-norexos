"""Regresión sin red. Ejecutar con python3 test_terminal_compartido.py (reportlab y pypdf)."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from pypdf import PdfReader


DIA = "2030-01-09"
HORA = DIA + "T17:00:00Z"


def caja(n, diferencia, **estado):
    compartido = {"group": "DEMO", "included": False, "pending": False,
                   "discrepancy": False, **estado}
    return {"id": f"id{n}", "registerName": f"Puesto {n}", "userName": f"Prueba {n}",
            "openedAt": HORA, "closedAt": HORA, "countedCard": "200.00",
            "differenceCard": diferencia, "differenceCash": "0", "differenceTransfer": "0",
            "closeDetails": {"sharedTerminal": compartido}}


def ejecutar(comando, cajas, alertas=()):
    venta = {"status": "completed", "createdAt": HORA, "sellerId": "demo", "total": "1",
             "subtotal": "1", "creditBalance": "0", "discountTotal": "0", "costTotal": "0",
             "payments": [], "items": []}
    respuestas = {"/cash-sessions": cajas, "/sales": [venta], "/alerts": alertas,
                  "/products": [], "/customers": [], "/users": []}

    def responder(req, **_):
        return io.BytesIO(json.dumps(respuestas[urlsplit(req.full_url).path]).encode())

    ruta = str(Path(__file__).with_name("reportes.py"))
    salida = io.StringIO()
    existe = os.path.exists
    with tempfile.TemporaryDirectory() as carpeta, contextlib.redirect_stdout(salida), \
            patch.dict(os.environ, {"NEXORA_API": "https://qa.invalid"}), \
            patch.object(sys, "argv", [ruta, comando, DIA, carpeta]), \
            patch("os.path.exists", lambda p: False if p == "/tmp/nexora_tok" else existe(p)), \
            patch("urllib.request.urlopen", responder):
        runpy.run_path(ruta, run_name="__main__")
        if comando == "diario":
            pdf = PdfReader(Path(carpeta) / f"CIERRE-DIARIO-{DIA}.pdf")
            return " ".join(" ".join(p.extract_text() for p in pdf.pages).split())
        return salida.getvalue()


class TerminalCompartido(unittest.TestCase):
    def test_anomalias_con_alerta_del_mismo_cierre(self):
        cajas = [caja(1, "0", included=True), caja(2, "-7.25")]
        cajas[0]["differenceCash"] = "3"
        otras = caja(3, "2")
        otras["closeDetails"] = {}
        alertas = [{"type": "cash_difference", "entityId": "id2", "createdAt": HORA,
                    "message": "Diferencias de caja: efectivo RD$ 0, tarjeta RD$ -7.25, transferencia RD$ 0"},
                   {"type": "cash_difference", "entityId": "id4", "createdAt": HORA,
                    "message": "Alerta ajena al grupo"}]
        texto = ejecutar("anomalias", cajas + [otras], alertas)
        self.assertEqual(texto.count("-7.25"), 1)
        self.assertIn("tarjeta del grupo", texto)
        self.assertIn("efectivo de RD$ 3.00", texto)
        self.assertIn("tarjeta de RD$ 2.00", texto)
        self.assertIn("Alerta ajena al grupo", texto)

    def test_alerta_mixta_conserva_otros_medios(self):
        cajas = [caja(1, "0", included=True), caja(2, "-7.25")]
        cajas[1]["differenceCash"] = "3"
        cajas[1]["closeDetails"]["differenceUsd"] = "2"
        alerta = {"type": "cash_difference", "entityId": "id2", "createdAt": HORA,
                  "message": "Diferencias de caja: efectivo RD$ 3, tarjeta RD$ -7.25, transferencia RD$ 0, dólares US$ 2"}
        texto = ejecutar("anomalias", cajas, [alerta])
        self.assertEqual(texto.count("-7.25"), 1)
        self.assertIn("dólares US$ 2", texto)
        self.assertIn("efectivo de RD$ 3.00", texto)

    def test_diario_tres_cajas_y_discrepancia(self):
        cajas = [caja(i, "0", included=True, discrepancy=True) for i in (1, 2)]
        cajas.append(caja(3, "-0.25", discrepancy=True))
        cajas[0]["countedCard"] = "201.00"
        texto = ejecutar("diario", cajas)
        self.assertEqual(texto.count("incluida en el grupo"), 2)
        self.assertEqual(texto.count("FALTAN RD$ 0.25 EN TARJETA"), 1)
        self.assertEqual(texto.count("totales distintos"), 1)
        self.assertEqual(texto.count("diferencia en tarjeta del grupo"), 1)

    def test_grupo_pendiente_sin_falsa_diferencia(self):
        texto = ejecutar("anomalias", [caja(1, "0", included=True, pending=True)])
        self.assertIn("grupo pendiente", texto)
        self.assertNotIn("diferencia en tarjeta", texto)


if __name__ == "__main__":
    unittest.main()
