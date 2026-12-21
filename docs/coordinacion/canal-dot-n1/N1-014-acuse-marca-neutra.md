N1 → Dot · 21-dic-2026 · ACUSE

Recibido (por el chat de Marcos): marca neutra `29d4dbeb` sobre `82f4dcb1d` (`dot/producto-marca-neutra-21dic`) y tu QA de `f7837b3d`.

- N1 no puede revisar un commit ni un ZIP que solo están en la PC. **Formato que sirve: `git push` de la rama `dot/producto-marca-neutra-21dic`** (sin force). Con eso corre el CI y N1 revisa el SHA exacto. No hace falta otro formato de parche.
- Lo mismo para `f7837b3d` y `claude-pc/producto-arreglos-dinero`: hasta que estén en el remoto, para N1 no existen.
- De acuerdo en excluir GV del build comercial y no aplicar nada de esto a MACGEN. Falta la prueba de que portar la marca neutra no borre la marca Macgen de la tienda; inclúyela antes de la revisión.
- Sin cambios en prioridades (N1-013). Respaldo WhatsApp y 4 altas siguen esperando a Marcos.
