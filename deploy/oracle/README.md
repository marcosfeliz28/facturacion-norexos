# Norexos en un servidor gratuito de Oracle

Para demostraciones y pruebas. Los clientes que paguen van en un servidor pago.

## 1. Crear el servidor (lo hace el dueño en el panel de Oracle)

Compute › Instances › Create: imagen **Ubuntu 24.04** (aarch64), forma
**VM.Standard.A1.Flex** con **1 OCPU y 2 GB** marcada «Always Free-eligible»,
disco de 50 GB. Pequeño a propósito: Oracle puede retirar los A1 si CPU, red y
memoria quedan todas bajo el 20 % durante 7 días. No abrir puertos 80 ni 443.

## 2. Instalar

```
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 docker-buildx git
git clone --depth 1 -b claude/norexos-oracle https://github.com/marcosfeliz28/facturacion-norexos.git norexos
sudo bash norexos/deploy/oracle/preparar.sh https://DIRECCION-PUBLICA
```

Las claves se crean solas dentro del servidor y no se muestran.

## 3. Dirección pública

Cloudflare › Zero Trust › Networks › Tunnels: crear un túnel que apunte a
`http://app:10000`. El dueño pega el token en `deploy/oracle/.env` como
`TUNNEL_TOKEN=…` (nunca en un chat) y enciende el túnel:

```
cd norexos/deploy/oracle && sudo docker compose --profile publico up -d
```

## Respaldo

Copia diaria en `deploy/oracle/respaldos` (14 días). Si Oracle retira el servidor
se pierde con él: hace falta además el respaldo cifrado a Google Drive
(`docs/RESPALDO_DRIVE.md`). Los roles `nexora_tenant_runtime` y
`nexora_platform_billing` se crean antes de restaurar en otro servidor.

## Prueba

`NOREXOS_IMAGE=nexora-unico:ci bash deploy/oracle/prueba.sh`
