# Desplegar Kinori GRATIS 24/7 en Oracle Cloud Always Free

Guía paso a paso para levantar **Kinori** con Docker + Caddy (HTTPS automático + WebSockets + SQLite persistente) pagando **\$0 USD/mes** de servidor.

---

## 1. Crear la VM gratuita en Oracle Cloud
1. Crea cuenta en [cloud.oracle.com](https://www.oracle.com/cloud/free/) (pide tarjeta solo para verificación, no cobra).
2. Ve a **Compute → Instances → Create Instance**:
   - **Imagen:** Ubuntu 24.04 Minimal o Standard.
   - **Shape:** **VM.Standard.A1.Flex** (ARM Always Free: empieza con `1 OCPU / 6 GB RAM` o `2 OCPU / 12 GB RAM`).
   - *Tip si sale "Out of host capacity":* elige **VM.Standard.E2.1.Micro** (AMD Always Free, 1 GB RAM). Como ya separamos `sentence-transformers` del contenedor de producción, Kinori corre holgado en 1 GB.
   - **Guarda la llave SSH** (`.key`) que se descarga.
3. Copia la **Public IP Address** de tu VM.

## 2. Abrir puertos 80 y 443
1. En Oracle Cloud: **Networking → Virtual Cloud Networks → tu VCN → Subnet → Security Lists → Add Ingress Rules**:
   - Source CIDR: `0.0.0.0/0` · Protocol: `TCP` · Destination Ports: `80,443`.
2. Conéctate por SSH a la VM y abre el firewall local de Ubuntu:
   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

## 3. Instalar Docker y clonar el repo
```bash
sudo apt update && sudo apt install -y git curl
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
# Cierra y vuelve a entrar por SSH para aplicar el grupo docker

git clone https://github.com/VictorMelendez4/cine-match.git kinori
cd kinori
```

## 4. Configurar `.env` y levantar todo
```bash
cp .env.example .env
nano .env
```
Rellena al menos:
```env
TMDB_API_KEY=TU_LLAVE_TMDB
DEMO_MODE=false
DOMAIN=kinori.app
VITE_PUBLIC_URL=https://kinori.app
CORS_ORIGINS=https://kinori.app
TELEMETRY_ADMIN_TOKEN=genera_un_token_largo_aqui
```
*(Si todavía no compras dominio, deja `DOMAIN=:80` y entra por `http://TU_IP_PUBLICA` para probar).*

Apunta el registro DNS `A` de tu dominio (`@` y opcional `www`) a la IP pública de la VM y levanta:
```bash
docker compose up -d --build
```
Listo: **Caddy** obtiene el certificado HTTPS automático y **Kinori** queda en línea 24/7 con WebSockets y `telemetry.db` persistente en el volumen `telemetry_data`.

---

## 5. Comandos del día a día (1 minuto)
- **Ver estado y logs:** `docker compose ps` · `docker compose logs -f kinori`
- **Actualizar tras hacer `git push` a `main`:**
  ```bash
  git pull && docker compose up -d --build
  ```
- **Consultar KPIs de validación (30 días):**
  ```bash
  curl -s -H "X-Telemetry-Token: TU_TOKEN" \
    "https://kinori.app/api/game/telemetry/summary?days=30"
  ```
