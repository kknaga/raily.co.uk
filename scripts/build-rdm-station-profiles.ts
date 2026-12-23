import "dotenv/config";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";

async function main() {
  const monthsArg = process.argv.find((a) => a.startsWith("--months="));
  const targetMonths = monthsArg
    ? monthsArg
        .slice("--months=".length)
        .split(",")
        .map((m) => m.trim())
        .filter((m) => /^\d{4}-\d{2}$/.test(m))
    : [];

  if (targetMonths.length > 0) {
    console.log(
      `[station-profiles] Targeted rebuild for ${targetMonths.length} month(s): ${targetMonths.join(", ")}`,
    );
    const monthsSql = sql.join(
      targetMonths.map((m) => sql`${m}`),
      sql`, `,
    );

    await db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM station_crowding_profiles
        WHERE source = 'rdm_rollups'
          AND period_key IN (${monthsSql})
      `);

      const insRes = await tx.execute(sql`
        INSERT INTO station_crowding_profiles (
          source,
          period_key,
          dow_group,
          slot_15m,
          tiploc,
          sample_count,
          avg_crowding_pct,
          peak_crowding_pct,
          boarders_avg,
          alighters_avg,
          updated_at
        )
        SELECT
          'rdm_rollups' AS source,
          year_month AS period_key,
          CASE dow
            WHEN 0 THEN 'mon'
            WHEN 1 THEN 'tue'
            WHEN 2 THEN 'wed'
            WHEN 3 THEN 'thu'
            WHEN 4 THEN 'fri'
            WHEN 5 THEN 'sat'
            ELSE 'sun'
          END AS dow_group,
          (slot_30m * 2) AS slot_15m,
          tiploc,
          SUM(sample_count)::int AS sample_count,
          ROUND(SUM(sum_pct)::numeric / NULLIF(SUM(sample_count), 0))::int AS avg_crowding_pct,
          MAX(ROUND(sum_pct::numeric / NULLIF(sample_count, 0))::int) AS peak_crowding_pct,
          NULL::int AS boarders_avg,
          NULL::int AS alighters_avg,
          NOW() AS updated_at
        FROM crowding_stop_rollups
        WHERE sample_count > 0
          AND year_month IN (${monthsSql})
        GROUP BY year_month, dow, slot_30m, tiploc
      `);

      console.log(
        `[station-profiles] Inserted ${insRes.rowCount ?? 0} rdm_rollups rows`,
      );
    });
  } else {
    console.log("[station-profiles] Cleaning malformed TIPLOC rows if any...");
    const delRes = await db.execute(sql`
      DELETE FROM crowding_stop_rollups
      WHERE LENGTH(tiploc) < 3 OR tiploc ~ '[^A-Z0-9]'
    `);
    console.log(
      `[station-profiles] Pruned ${delRes.rowCount ?? 0} malformed TIPLOC rows`,
    );

    console.log(
      "[station-profiles] Rolling up crowding_stop_rollups into station_crowding_profiles (source = rdm_rollups)...",
    );

    await db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM station_crowding_profiles
        WHERE source = 'rdm_rollups'
      `);

      const insRes = await tx.execute(sql`
        INSERT INTO station_crowding_profiles (
          source,
          period_key,
          dow_group,
          slot_15m,
          tiploc,
          sample_count,
          avg_crowding_pct,
          peak_crowding_pct,
          boarders_avg,
          alighters_avg,
          updated_at
        )
        SELECT
          'rdm_rollups' AS source,
          year_month AS period_key,
          CASE dow
            WHEN 0 THEN 'mon'
            WHEN 1 THEN 'tue'
            WHEN 2 THEN 'wed'
            WHEN 3 THEN 'thu'
            WHEN 4 THEN 'fri'
            WHEN 5 THEN 'sat'
            ELSE 'sun'
          END AS dow_group,
          (slot_30m * 2) AS slot_15m,
          tiploc,
          SUM(sample_count)::int AS sample_count,
          ROUND(SUM(sum_pct)::numeric / NULLIF(SUM(sample_count), 0))::int AS avg_crowding_pct,
          MAX(ROUND(sum_pct::numeric / NULLIF(sample_count, 0))::int) AS peak_crowding_pct,
          NULL::int AS boarders_avg,
          NULL::int AS alighters_avg,
          NOW() AS updated_at
        FROM crowding_stop_rollups
        WHERE sample_count > 0
        GROUP BY year_month, dow, slot_30m, tiploc
      `);

      console.log(
        `[station-profiles] Inserted ${insRes.rowCount ?? 0} rdm_rollups rows`,
      );
    });
  }

  console.log("[station-profiles] Running ANALYZE on crowding tables...");
  await db.execute(sql`ANALYZE crowding_stop_rollups`);
  await db.execute(sql`ANALYZE station_crowding_profiles`);
  console.log("[station-profiles] Done.");
  await closeDb();
}

main().catch((err) => {
  console.error("[station-profiles] Fatal error:", err);
  process.exit(1);
});
