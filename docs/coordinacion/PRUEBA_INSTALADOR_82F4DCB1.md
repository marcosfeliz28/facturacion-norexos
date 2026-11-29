# Prueba limpia del instalador de `producto-nexora` (82f4dcb1, run #3620)

Hecha por Claude PC el 29-nov-2026, entre las 11:31 y las 12:10, a pedido de Marcos. No se cambió código.

- **Instalador:** `C:\nexora-instaladores\82f4dcb1d851f9e4a4990e511af47e80762a5334\Norexos-Setup-0.1.1-prueba.exe`. Lo dejó en la PC el paso «Guardar instalador en la PC (runner propio)».
- **SHA-256:** `927baaa0bfb4e3253d3160e2a6aea20bb75cf6c2803c0e938757e1a832cfe942`. Coincide con el `.sha256.txt` del CI.
- **Máquina:** Windows Sandbox, un Windows 11 Enterprise 26100 nuevo en cada arranque. Al iniciar no tenía Node, `psql`, servicios de Norexos/FitStore ni carpeta `FitStore POS` (`00-estado-inicial.txt`).
- **Cómo se instaló:** el `.exe` se copió a Descargas con marca de Internet (`Zone.Identifier`, ZoneId=3) para que Windows lo trate como una descarga real.
- **Datos usados:** dueño «Prueba Sandbox», correo `p@ejemplo.test`, y contraseña y PIN desechables generados para la prueba. No se usaron datos reales y no se anotaron.
- **Evidencia:** está en `docs/coordinacion/prueba-instalador-82f4dcb1/`: capturas, salidas de consola y los scripts usados.

## Resumen

| Paso | Resultado |
|---|---|
| 1. Instalar sin firma | **Bloqueado** por Smart App Control en Windows 11 limpio. Con Smart App Control apagado (solo en el Sandbox), sale el SmartScreen esperado y la instalación sigue. |
| 2. Arranca, empresa y administrador, POS | **OK.** El instalador crea el dueño administrador y la sucursal «Norexos». El inicio de sesión y el Punto de venta abren. |
| 3. Licencia: 7 días de prueba | **FALLA.** Este `.exe` no trae el módulo de licencia: `GET /api/local-license/status` devuelve 404. |
| 4. Cancelar a la mitad y reinstalar | **Cancelar no es posible desde el asistente.** Tras cortar el proceso a la fuerza, la reinstalación termina bien. |
| 5. Ruta con espacios y Node distinto | **OK.** |
| 6. Desinstalar sin restos | **OK** (con «borrar datos» = Sí). |

## 1. Instalación sin firma

1. Al hacer doble clic en el `.exe` desde Descargas, **Smart App Control** lo bloquea. No hay opción «Ejecutar de todos modos», solo «Okay» (`01-smart-app-control-bloquea.jpg`). El texto del aviso:
   > Smart App Control blocked an app that may be unsafe. We blocked C:\Users\WDAGUtilityAccount\Downloads\Norexos-Setup-0.1.1-prueba.exe because we could not verify its publisher to confirm it was safe to run.
2. **Sin marca de Internet** (abierto desde la carpeta compartida), lo bloquea igual (`02-smart-app-control-sin-marca-internet.jpg`).
3. Con permiso de Marcos, se apagó Smart App Control **solo dentro del Sandbox**: `VerifiedAndReputablePolicyState` pasó de 1 a 0 y `CiTool --refresh` devolvió `OperationResult 0` (`01-sac-off.txt`).
4. Después de eso, sale el **SmartScreen** esperado: «Windows protected your PC… Publisher: Unknown publisher», con «Run anyway» (`03-smartscreen.jpg`).

**Qué importa:** en un Windows 11 nuevo donde Smart App Control esté activo, el cliente **no puede** instalar este `.exe` sin firma. Para el cliente, la única salida sería apagar Smart App Control, y eso no se puede volver a encender sin reinstalar Windows. La firma del `.exe` deja de ser algo opcional en Windows 11. La decisión de firmar es de Marcos.

Otros detalles que se ven en este paso:
- El asistente se llama «**Nexora POS**», no «Norexos» (`04-bienvenida-nombre-nexora-pos.jpg`). El acceso directo sí dice «Norexos».
- **Acentos rotos** en las páginas propias del asistente: «dueÃ±o», «ContraseÃ±a», «demostraciÃ³n», «dÃ­gitos», «conservarÃ¡n», «guÃ­a» (`05-pagina-dueno-acentos-rotos.jpg`, `11a-desinstalar-pregunta-borrar-datos.jpg`). Parece texto UTF-8 mostrado como ANSI. No se investigó la causa.

## 2. Arranque, administrador y POS

- La instalación tardó unos 5 minutos. Al final, «Abrir Norexos» abre `https://localhost:4173`.
- Se puede entrar con el correo y la contraseña del dueño. Aparece «Hola, Prueba», con el usuario «Prueba Sandbox · Administrador» y la sucursal «Norexos» (`09-sesion-admin-resumen.jpg`). El instalador no tiene un paso aparte para crear la empresa: crea la sucursal por su cuenta.
- El Punto de venta abre con el catálogo vacío y la caja sin abrir (`10-punto-de-venta.jpg`).
- Quedan corriendo los servicios `FitStoreAPI`, `FitStoreWeb` y `FitStorePostgreSQL`, las tareas «Respaldo diario» y «Actualizar HTTPS», las reglas de firewall «HTTPS red local» y «Bloquear API directa», y el certificado «FitStore POS CA» (`10b-instalado.txt`).
- La aplicación se llama a sí misma «nexora» en el menú y «NOREXOS» en la pantalla de entrada.

## 3. Licencia (7 días de prueba)

Salida exacta (`08-licencia.txt`):

```
https://localhost:4173/api/local-license/status -> {"statusCode":404,"message":"Cannot GET /api/local-license/status"} [HTTP 404]
https://localhost:4173/api/health -> {"status":"ok"} [HTTP 200]
```

- La interfaz no muestra ningún aviso de prueba ni de licencia.
- **Causa probable:** el job `windows-installer` del CI arma el instalador clásico (`instalador/build.ps1 -SinInstalarNSIS`, línea 272 de `ci.yml`), no el perfil `pnpm instalador:producto-local`. Según `instalador/README.md`, solo ese perfil genera `Norexos-Local-Setup-<versión>.exe` con la política de licencia, y además necesita `NEXORA_LICENSE_PUBLIC_KEY`. En `App.tsx`, la sección Licencia solo aparece si `VITE_PRODUCT_LOCAL_LICENSE === "required"`.
- Para probar la licencia hace falta el `.exe` del perfil `producto-local`. Esa decisión es de Norexos 1.

## 4. Cancelar a la mitad y reinstalar

- En el asistente, **«Cancelar» y la X de la ventana están deshabilitados** mientras copia archivos (`Extraer: …`). La instalación no se puede cancelar a la mitad desde la interfaz.
- Para simular el corte se usó `taskkill /F /T` sobre el setup, con la barra en un 75 % (`06-abortar.txt`):
  ```
  SUCCESS: The process with PID 6108 (child process of PID 8116) has been terminated.
  ```
- **Restos tras el corte:** quedó `C:\Program Files\FitStore POS` con 26.288 archivos (unos 475 MB: `app`, `MANIFEST.sha256`, `THIRD_PARTY_NOTICES.txt`, `VERSION`). No quedaron servicios, `ProgramData` ni clave de desinstalación (`06b-restos-tras-corte.txt`). Esa carpeta a medias no aparece en «Agregar o quitar programas».
- **Reinstalación encima:** terminó bien («Nexora POS ha sido instalado en su sistema») y se puede entrar al sistema (`07-reinstalacion-tras-corte-ok.jpg`).

## 5. Ruta con espacios y Node distinto

- Antes de instalar se puso Node **24.22.3** primero en el PATH de la máquina. El instalador trae Node **24.21.0**. Comprobado: `where node` → `C:\NodeOtro\node.exe`, `v24.22.3` (`12-paso5-path.txt`).
- Se instaló con `/D=C:\Mi Tienda\Norexos POS` sobre la máquina ya desinstalada (`13-paso5-verificar.txt`):
  - `InstallLocation` = `C:\Mi Tienda\Norexos POS`.
  - Los 3 servicios corren desde esa ruta, con las comillas bien puestas.
  - Los procesos `node` en ejecución son `C:\Mi Tienda\Norexos POS\runtime\node\node.exe`: usa su propio Node, no el del sistema.
  - `health` responde `{"status":"ok"}` y se puede entrar al sistema (`12-paso5-instalado-ruta-espacios.jpg`, `13-paso5-sesion-ok.jpg`).
- Nota: la ruta por defecto (`C:\Program Files\FitStore POS`) también tiene espacios y funcionó en los pasos 2 y 4.

## 6. Desinstalar

- Al desinstalar, el programa pregunta dos veces si borrar la base, la configuración, los certificados y los respaldos locales. Se respondió **Sí** las dos veces para comprobar una limpieza total. Con «No», los datos quedan a propósito.
- La desinstalación tardó unos 4 minutos, porque borra unos 35.000 archivos uno por uno.
- **Después de desinstalar** (`11-tras-desinstalar.txt`) no queda nada:
  - Ningún proceso, servicio, puerto en escucha, tarea programada, regla de firewall ni certificado.
  - No existen `C:\Program Files\FitStore POS`, `C:\ProgramData\FitStore POS`, los accesos directos del escritorio y del menú Inicio, la clave de desinstalación ni `HKLM\Software\FitStore POS`.

## No probado

- **Windows 10:** la prueba fue en Windows 11 (Sandbox). En Windows 10 no existe Smart App Control y debería salir directamente el SmartScreen. Hay un ISO de Windows 10 en la PC si se quiere repetir allí.
- **Reinicio del equipo:** Windows Sandbox no permite reiniciar, así que no se probó que los servicios arranquen solos después de un reinicio.
- **Desinstalar con «No»:** no se probó desinstalar conservando los datos y volver a instalar encima de esos datos.
- **Instalación silenciosa** (`/S /ANSWER=`).
- **Licencia:** no se pudo probar con este `.exe`.

## Incidente durante la prueba

Al escribir un comando dentro del Sandbox, la herramienta lo pegó desde el portapapeles de la PC. Se pegó un texto que Marcos tenía copiado, y Edge lo buscó en Bing desde dentro del Sandbox. Se cerró, desde entonces se usaron solo archivos `.cmd` con doble clic, y Marcos fue avisado.
