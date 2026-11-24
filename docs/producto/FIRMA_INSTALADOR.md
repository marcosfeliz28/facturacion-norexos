# Firma de código del instalador de Windows

**Regla de la dueña:** el instalador de la primera venta sale SIEMPRE firmado.
**Estado:** el CI ya tiene un paso de firma opcional. No hay certificado ni
secretos todavía; sin ellos el `.exe` sale sin firmar y el CI no falla.

Precios verificados el 24-nov-2026 en las páginas oficiales citadas. Las páginas
de SSL.com no muestran fecha; los precios son en dólares y pueden cambiar. Antes
de pagar, confirma el precio en la página de pedido.

## Opciones reales

| Opción                                            | Costo aprox. por año (1.er año)                                | Elegible para una empresa en República Dominicana                                                                    | Fuente                                                                                                                                                              |
| ------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Azure Artifact Signing (antes Trusted Signing)    | unos US$9.99 al mes (~US$120/año)                              | **No.** Microsoft lo limita a organizaciones de EE. UU., Canadá, UE y Reino Unido.                                   | [Microsoft Learn, code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) (actualizada 10-nov-2026)           |
| Certificado OV + eSigner (SSL.com, nube)          | OV US$129 + eSigner Tier 1 US$15/mes (240 firmas) ≈ **US$309** | Sí, en principio: es un CA comercial mundial. Confirmar con SSL.com que acepta documentos de una empresa dominicana. | [SSL.com OV](https://www.ssl.com/products/software-integrity/code-signing/ov/), [SSL.com eSigner](https://www.ssl.com/products/software-integrity/signing-service/) |
| Certificado EV + eSigner (SSL.com)                | EV US$349 + eSigner ≈ **US$529** o más                         | Sí, mismo caveat.                                                                                                    | [SSL.com EV](https://www.ssl.com/products/software-integrity/code-signing/ev/)                                                                                      |
| OV de otro CA (DigiCert, Sectigo) con token o HSM | US$150–300 el certificado, más token o HSM                     | Sí, pero el token físico complica el CI.                                                                             | [Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)                                                           |
| Firma en la nube de otro proveedor                | No verificado                                                  | —                                                                                                                    | Sin fuente confirmada                                                                                                                                               |

Notas:

- **No se puede exportar un `.pfx` con la clave** de un certificado OV o EV
  nuevo. El CA/Browser Forum exige desde junio de 2023 que la clave esté en un
  HSM o token (Microsoft Learn lo confirma para OV). Por eso el plan anterior de
  guardar un `.pfx` en base64 como secreto ya no sirve: se reemplazó.
- **EV ya no da ventaja en SmartScreen.** Microsoft indica que desde 2024 el
  EV pierde el atajo de reputación inmediata. Pagar EV solo por eso ya no se
  justifica.
- **Ninguna firma evita el aviso del todo al principio.** SmartScreen se basa en
  reputación. Un instalador firmado con certificado nuevo puede mostrar el aviso
  «editor desconocido» durante las primeras descargas; la reputación se acumula
  al firmar versiones seguidas con la misma identidad. Así lo dice Microsoft.
  Hay que explicárselo a la dueña para que no espere cero avisos el primer día.
- **Azure Artifact Signing sería lo más barato y el mejor para CI**, pero no
  aplica a Grupo Macgen desde República Dominicana según la página oficial. Si
  la empresa tuviera una entidad en EE. UU., Canadá, la UE o el Reino Unido, se
  podría reconsiderar; no se investigó más.
- **SignPath Foundation** es gratis solo para proyectos open source; no aplica.

## Recomendación

**OV de SSL.com con eSigner en la nube (plan Tier 1).** Razones:

1. Es la opción de menor costo que sí puede comprar una empresa dominicana (en
   principio; falta confirmarlo con SSL.com).
2. La clave vive en el HSM de la nube, así que el CI firma sin token físico y sin
   secretos de archivo `.pfx`.
3. 240 firmas al año bastan para las versiones del instalador. Además, SSL.com
   ofrece 30 días de firma gratis con un certificado nuevo, según su página.
4. EV no compensa su precio mientras no dé ventaja en SmartScreen.

Costo recomendado: unos **US$309 el primer año** y unos US$309 cada año
después (US$129 del certificado y US$180 de eSigner Tier 1 si se paga por año;
si se paga mes a mes son US$15/mes). Confirmar el precio en la página de pedido.

## Qué quedó en el CI

El paso **«Firmar el instalador (opcional, solo con secretos ESIGNER\_*)»** de
`.github/workflows/ci.yml` hace lo siguiente:

- Si `ESIGNER_USERNAME` y `ESIGNER_PASSWORD` están vacíos, escribe que el
  instalador sale sin firmar y termina bien.
- Si hay secretos pero falta CodeSignTool (variable `CODESIGNTOOL_DIR`), **falla**.
- Si hay secretos, llama a CodeSignTool de SSL.com para firmar el `.exe`, luego
  comprueba con `Get-AuthenticodeSignature` que el estado es `Valid`. Si no lo
  es, **falla**.
- Después se calcula el SHA-256 del `.exe` ya firmado.

Secretos y variable (se configuran en GitHub › Settings › Secrets and variables
› Actions; no se imprimen ni se guardan en el repositorio):

| Nombre                  | Tipo     | Qué es                                                    |
| ----------------------- | -------- | --------------------------------------------------------- |
| `ESIGNER_USERNAME`      | secreto  | Usuario de la cuenta eSigner de SSL.com                   |
| `ESIGNER_PASSWORD`      | secreto  | Contraseña de esa cuenta                                  |
| `ESIGNER_CREDENTIAL_ID` | secreto  | ID del certificado en eSigner                             |
| `ESIGNER_TOTP_SECRET`   | secreto  | Semilla TOTP de la autenticación en dos pasos             |
| `CODESIGNTOOL_DIR`      | variable | Carpeta con `CodeSignTool.bat` ya descargada y verificada |

**Advertencia honesta:** la sintaxis del comando `CodeSignTool.bat sign` y sus
parámetros salen de la documentación de SSL.com como se conoce, pero **no se
probaron** en esta sesión: no hay secretos, no hay certificado y no se descargó
CodeSignTool. Antes de activar la firma para la primera venta:

1. Descargar CodeSignTool desde la página de SSL.com, comprobar su SHA-256 y
   guardar la carpeta en el runner (o un paso que la descargue fijando el hash).
2. Probar la firma en una rama `claude-pc/*` con el certificado real y comprobar
   con `Get-AuthenticodeSignature` en una PC Windows.
3. Confirmar en el `.exe` el sello de tiempo y el nombre de Grupo Macgen.

## Decisiones para la dueña

1. **Comprar OV de SSL.com con eSigner Tier 1** (unos US$309 el primer año) o
   elegir otro CA. Hace falta que la empresa se valide con documentos.
2. **Quién recibe la validación y la cuenta de SSL.com** (correo y teléfono de la
   empresa, no personal).
3. **Si también se firman los binarios internos** (`node.exe`, PostgreSQL,
   WinSW). Hoy solo se firma el instalador. Firmar lo interno reduce falsos
   positivos de antivirus, pero aumenta el tiempo de compilación. No se decidió.
4. **Aviso al cliente:** la primera semana puede seguir apareciendo el aviso de
   SmartScreen aunque esté firmado. Conviene decírselo en el manual de
   instalación.
