# Rotación de claves de licencia (guardia de CI)

Complementa `LICENCIA_LOCAL.md` y `DISENO_SERVIDOR_LICENCIAS.md` §3.2-3.3. La fuente de verdad de qué claves puede llevar un instalador es `instalador/tools/license-trusted-keys.json`.

## Qué comprueba el guardia (sin mirar `CI`)
- `build.ps1 -ProductoLocal` falla si alguna clave de `NEXORA_LICENSE_PUBLIC_KEY` no está en la lista, está `test` o `compromised`, o si ninguna es `active`. Después revisa la carpeta `instalador/build/payload` con `verify-license-artifact.mjs`.
- El workflow `release-license-guard` repite todo en el runner (solo a mano o con etiqueta `v*`/`local-v*`), con la pública de producción en el secreto `NEXORA_LICENSE_PUBLIC_KEY` del entorno `release`.
- Huella = SHA-256 (hex) del SPKI DER: `node -e "const c=require('crypto');console.log(c.createHash('sha256').update(c.createPublicKey(require('fs').readFileSync(0)).export({type:'spki',format:'der'})).digest('hex'))" < clave.pem`.

## Estados
`active` (firma y se acepta), `retired` (solo se acepta, gracia de 90 días), `compromised` (nunca se acepta), `test` (solo la clave de pruebas del CI; jamás en un release).

## Alta de una clave
1. Generar el par Ed25519 en el servicio de firma; la privada queda solo ahí y en el respaldo cifrado de Marcos.
2. Calcular la huella y agregar `{kid, fingerprint, status:"active"}` a la lista (PR revisado).
3. Poner la pública en el secreto del entorno `release` y construir. Con la clave anterior aún `active`, el instalador lleva ambas (varios bloques PEM).

## Retiro (rotación normal)
1. Fase 2 de §3.2: el servidor firma con la nueva; la anterior pasa a `retired` en la lista.
2. Gracia de **90 días**: seguir publicando instaladores con ambas, reemitir licencias desde el panel y confirmar que ningún cliente conserve el `kid` viejo.
3. Pasados los 90 días y con todo reemitido: quitar la pública vieja de `NEXORA_LICENSE_PUBLIC_KEY` y dejar su fila en la lista (histórico).

## Compromiso de una clave
1. Marcar la fila como `compromised` y publicar ya: ningún build nuevo podrá llevarla.
2. Sin gracia: emitir con la clave nueva y reemitir a todos; los equipos sin reemitir quedan en solo lectura hasta pegar la licencia nueva.
3. Dejar constancia en la bitácora del operador (motivo, fecha, clientes afectados).

## Límites conocidos
El `.exe` de NSIS va comprimido: se verifica el contenido que NSIS empaqueta (`payload`), no el `.exe` por dentro. Mientras la lista no tenga una clave de producción `active`, todo build local falla a propósito.
