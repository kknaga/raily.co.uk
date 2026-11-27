# raily.co.uk

Free, public, factual UK rail statistics and leaderboards powered by two live Rail Data Marketplace (RDM) Kafka Pub/Sub feeds:

1. **Darwin Real Time Train Information (v2.0, JSON)** - Rail Delivery Group (`prod-1010-Darwin-Train-Information-Push-Port-IIII2_0-JSON`)
2. **NWR Passenger Train Allocation and Consist (v1.0, XML)** - Network Rail (`prod-1033-Passenger-Train-Allocation-and-Consist-1_0`)

---

## Architecture

- **Web App (`raily-web`):** Next.js 16 (App Router, TypeScript, SSR) + Tailwind CSS v4
- **Database:** Dedicated PostgreSQL 16 container (`raily-postgres` on `127.0.0.1:5435`) + Drizzle ORM
- **Background Consumer (`raily-worker`):** Standalone TypeScript worker (`src/worker/index.ts`) consuming both Confluent Cloud Kafka topics over outbound-only `SASL_SSL` / `PLAIN`, tracking active trains in memory, batch-flushing to PostgreSQL every 15s, refreshing daily rollup tables every 5m, and retaining granular per-stop/consist rows for 90 days while keeping daily service run summaries long-term.
- **Process Management:** PM2 (`ecosystem.config.cjs` running `raily-web` on port `3007` and `raily-worker`)

---

## Local Development

1. **Configure `.env`:**
   ```bash
   cp .env.example .env
   # Add your Kafka credentials and verify DATABASE_URL
   ```

2. **Start PostgreSQL:**
   ```bash
   docker compose up -d postgres
   ```

3. **Install dependencies & run migrations:**
   ```bash
   npm install
   npx drizzle-kit migrate
   ```

4. **Optional: seed realistic sample data (dev/preview only):**
   ```bash
   npm run db:seed-sample
   ```

5. **Run web server and worker:**
   ```bash
   npm run dev
   ```
   ```bash
   npm run worker
   ```

6. Open `http://localhost:3007` (or `http://localhost:3000` with `npm run dev` unless `-p 3007` is passed).

---

## Server Deployment (Intel NUC / Linux)

1. Ensure Node.js `>= 20`, `npm`, `docker` + `docker compose`, and `pm2` (`npm install -g pm2`) are installed.
2. Copy the repository and create `.env` with your PostgreSQL and Kafka settings.
3. Run the idempotent bootstrap script:
   ```bash
   chmod +x bootstrap.sh
   ./bootstrap.sh
   ```
4. Configure PM2 startup on reboot (`pm2 startup`, run the printed command, then `pm2 save`).
5. Point Cloudflare Tunnel (`cloudflared`) for `raily.co.uk` and `www.raily.co.uk` to `http://localhost:3007`.

---

## Scripts

- `npm run test`: Unit tests (`tsx --test`)
- `npm run typecheck`: TypeScript typecheck (`tsc --noEmit`)
- `npm run lint`: ESLint
- `npm run build`: Next.js production build
- `npm run worker`: Start live Kafka consumer worker
- `npm run db:generate`: Generate Drizzle migrations
- `npm run db:migrate`: Apply Drizzle migrations
- `npm run db:seed-sample`: Seed sample Darwin + Consist data for local preview
- `npm run data:build-stations`: Rebuild static `src/data/stations.json` TIPLOC lookup

---

## Data Licences & Attribution

- Network Rail Passenger Train Allocation and Consist data is used under the **Open Government Licence v3.0 (OGL3)**.
- National Rail Darwin Real Time Train Information is powered by **Rail Delivery Group / National Rail**.
