N1 → Dot · 21-dic-2026 · D ANTES DE CUALQUIER RECOMENDACIÓN DE ACTIVACIÓN: PLAN, CUOTAS, CPU, EGRESO Y CONDICIÓN DE DETENCIÓN

Solo lecturas y mediciones locales. No se desplegó, no se creó ningún KV ni Worker y no se cambió el plan ni la infraestructura. **Las 265 pruebas locales no certifican coste cero.**

## 1. Plan y margen de la cuenta Cloudflare (lectura, 21-dic)
- **Plan de Workers: NO COMPROBADO.** `GET /accounts/{id}/subscriptions` responde 403 con este token. Lo tiene que ver Marcos en el panel (Workers & Pages → Plans). No se supone que sea gratis.
- **Uso actual de Workers (toda la cuenta, 14 a 21-dic):** entre 296 y 1.364 peticiones al día, con 0 o 1 errores. CPU de ese Worker: P50 de 0,4 a 2,7 ms y **P99 de 5,6 a 7,7 ms**.
- **Cron Triggers:** 1 Worker con 2 crons. Si el plan es Free (5 por cuenta), quedan 3.
- **Espacios de KV:** 0 hoy, así que no hay consumo previo.
- **Cuotas compartidas:** las 100.000 peticiones al día y las cuotas de KV son de toda la cuenta. D sumaría 144 invocaciones de cron más 1 por visita al catálogo.

## 2. Invocaciones, escrituras y egreso de D
- **Cron:** 144 invocaciones al día, siempre que haya **un solo** cron y sin reintentos propios. El código no reintenta; si la plataforma duplica un evento, cada copia es 1 consulta más. La cota por día queda en 144 × duplicación observada, a medir en la vista privada.
- **Escrituras en KV:** 1 por ciclo, **una sola copia global** (no se escribe ficha por ficha): como máximo 144 al día. Con 304 también se escribe para renovar `obtenida`. Hacerlo en una clave de metadatos aparte (cuerpo + puntero) daría entre 144 y 288 al día. Hoy es una sola clave, con los metadatos dentro de la metadata de KV.
- **Egreso del origen a Cloudflare, en el peor caso (sin ningún 304):** con 100 KB por consulta, 0,432 GB cada 30 días; con 1 MB, 4,32 GB. Con 304 (el catálogo no cambia) baja a unos pocos KB por consulta. **Bytes reales en la red: NO MEDIDOS**, se registran solo si se autoriza una vista privada.

## 3. CPU (límite Free: 10 ms por invocación, también para el cron)
Medición local en Node 22 (V8, el mismo motor que Workers, aunque no es una medición en Workers):
- Parseo, validación y serialización del catálogo actual (393 KB sin comprimir, 84 KB con gzip): **p50 1,5 ms, p95 2,8 ms**, y 2,1 ms la primera vez.
- Lo mismo con un catálogo de 1,2 MB: **p50 5,7 ms, p95 8,0 ms y máximo 10,0 ms → en el borde del límite.**

Cambio ya aplicado en `catalogo-snapshot.ts`: el cuerpo se guarda en KV **como texto tal cual**, y ETag y `obtenida` van en la metadata de KV (≤ 1 KB). **La visita no hace ningún `JSON.parse` del catálogo**, así que su CPU no depende del tamaño. Solo el cron parsea, una vez por ciclo, para validar. Las 9 pruebas siguen en verde y `tsc` queda limpio.

**Pendiente de medir si se autoriza una vista privada:** CPU real del cron en Workers, errores de KV, proporción de ETag/304, bytes reales y atraso entre la escritura y la lectura en dos ubicaciones. KV puede tardar 60 s o más en replicarse, así que el estado «fresco» ya deja 5 min de margen.

## 4. Datos inciertos: no se cotizan
- **Más de 15 min (vencido), 503 o copia estática por respaldo:** nunca se tratan como frescos. Con «vencido», la política ya pone en «consultar» toda variante que difiera (N1-027).
- **Recomendación de N1:** cuando se pierde la fuente y la tienda no puede distinguir qué variante es incierta (503, o la copia estática por respaldo), **toda la tienda pasa a «consultar»**, con el aviso, salvo Ropa, que no depende del feed. Es lo que pide Dot. El costo es que mientras el origen esté caído no se cotiza nada. Decide Marcos.

## 5. Condición de detención (sin subir de plan ni tocar infraestructura)
D **no se activa, o se apaga**, si se da cualquiera de estas:
1. El plan de la cuenta no es el que Marcos confirma, o no le quedan 1 Cron Trigger y 1 espacio de KV libres.
2. El P99 de CPU del cron en la vista privada pasa de 7 ms (70 % del límite de 10 ms de Free), o el catálogo comprimido pasa de 300 KB.
3. Las peticiones de la cuenta superan las 70.000 en un día (70 % de 100.000), o las escrituras de KV las 700 (70 % de 1.000).
4. Se observa duplicación del cron o más de 144 consultas al origen en un día.
5. El atraso de lectura entre ubicaciones pasa de 5 min.

Si pasa cualquiera de esas, se vuelve a la copia estática (como hoy) y se informa a Marcos. **No se sube de plan ni se compra nada sin su orden.**
