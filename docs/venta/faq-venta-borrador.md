# Preguntas frecuentes de venta (borrador sin verificar)

Redactado por Claude PC el 22-nov-2026. Hechos de `docs/qa/FASE1_VERIFICACION_DEEPSEEK.md` (rama `claude/facturacion-app-architecture-a3bz90`) y del código de `producto-nexora` 81f4111c. Lo que no está confirmado va marcado. No hay testimonios ni cifras de clientes.

1. **¿Norexos emite facturas electrónicas e-CF?**
   No. Asigna tus NCF B01 y B02 de los rangos que tu empresa tiene autorizados con la DGII. No emite e-CF ni envía nada a la DGII. (`ncf-sequences.ts`; verificación 8)

2. **¿Cómo cargo mis rangos de NCF?**
   En Ajustes › Comprobantes. Declaras tipo, rango autorizado y número siguiente. (`NcfSequenceSettings.tsx`)

3. **¿Qué pasa si no tengo rango de NCF cargado?**
   No se completa la venta. El sistema indica dónde declararlo. (`sales.ts`, `takeNcf`)

4. **¿Funciona sin internet?**
   Existe la venta sin conexión, pero viene apagada por defecto. La dueña la activa para su empresa. (`admin.ts:104`, `offline-sales.ts`; verificación 6)

5. **¿Puedo usar Google Drive para mis respaldos?**
   En la versión instalada en tu PC sí. En la versión en la nube no está disponible. (`app.ts:97,134`; verificación 7)

6. **¿Mis cookies y sesiones son seguras?**
   Las cookies de sesión son HttpOnly, Secure en producción y SameSite=Strict. (`auth.ts:404-420`; verificación 9)

7. **¿Cuánto cuesta?**
   [DECISIÓN DUEÑA: precios publicados y si incluyen ITBIS. La página todavía dice «+ ITBIS» en unos puntos y no en otros.]

8. **¿Hay prueba gratis?**
   [FALTA INFORMACIÓN: la página dice «Prueba por invitación»; confirmar condiciones antes de publicar.]

9. **¿Qué pasa si se corta la luz o internet en la caja?**
   Por defecto la venta se registra en línea. Con la venta sin conexión activa, ver pregunta 4. [FALTA INFORMACIÓN: tiempos y límites de esa modalidad.]

10. **¿Tiene caja ciega?**
    Sí: la cajera declara lo contado sin ver el total esperado. El cuadre se compara al cerrar. (glosario `docs/GLOSARIO.md`)

11. **¿Cómo funciona el crédito a clientes?**
    Se registra el saldo por cliente, con cobros parciales y transferencias que quedan por verificar hasta confirmarse. (`sales.ts`, cobros de crédito)

12. **¿La cajera puede dar descuentos?**
    Sí. Un descuento por debajo del 15 % se cobra y deja aviso al administrador. (decisión de la dueña, 20-nov)

13. **¿Dónde se guardan mis datos?**
    [FALTA INFORMACIÓN: la verificación indica que el proveedor de nube y de correo están en EE. UU.; confirmar la redacción legal con la dueña.]

14. **¿Puedo exportar mis reportes?**
    Sí, hay exportaciones de reportes. (`reportes-export`; revisar nombre exacto en pantalla antes de publicar)

15. **¿Qué pasa si quiero cancelar?**
    [FALTA INFORMACIÓN: condiciones de cancelación en Términos y Contrato, pendientes de decisión.]
