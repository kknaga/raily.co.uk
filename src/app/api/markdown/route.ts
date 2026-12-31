import { NextResponse, type NextRequest } from "next/server";
import { formatTimeHm } from "@/lib/format";
import { estimateMarkdownTokens } from "@/lib/markdown/contentNegotiation";
import {
  buildCorridorSlug,
  getCrowdingHubData,
  getHomeLivePreviewTrains,
  getStationCrowdingDetail,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";
import { getCorridorLiveOnlyTrips } from "@/lib/queries/live-trips";
import { getRouteProfile, getStationProfile } from "@/lib/queries/profiles";
import { absoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

function markdownResponse(
  body: string,
  opts: { status?: number; cacheControl?: string } = {},
): NextResponse {
  const status = opts.status ?? 200;
  const cacheControl =
    opts.cacheControl ?? "public, s-maxage=120, stale-while-revalidate=300";
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Vary: "Accept",
      "X-Markdown-Tokens": String(estimateMarkdownTokens(body)),
      "Cache-Control": cacheControl,
      "X-Robots-Tag": "index, follow",
    },
  });
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function GET(request: NextRequest) {
  const rawPath = request.nextUrl.searchParams.get("path") ?? "/";
  const cleanPath =
    (rawPath.startsWith("/") ? rawPath : `/${rawPath}`).replace(/\/+$/, "") ||
    "/";

  try {
    if (cleanPath === "/") {
      const trains = await getHomeLivePreviewTrains("all", 6);
      const lines = [
        "# raily.co.uk — Live UK Train & Carriage Crowding",
        "",
        `Canonical URL: ${absoluteUrl("/")}`,
        "",
        "Live UK train and per-carriage crowding, real-time train location, historical busyness by time/day/month, and live departures.",
        "",
        "## Key Pages",
        "",
        `- [Live Crowding Hub](${absoluteUrl("/crowding")})`,
        `- [Network Crowding Stats](${absoluteUrl("/stats")})`,
        `- [Reliability Leaderboards](${absoluteUrl("/reliability")})`,
        `- [Delay Repay Checker](${absoluteUrl("/delay-repay")})`,
        `- [Operators](${absoluteUrl("/operators")})`,
        "",
      ];
      if (trains.length > 0) {
        lines.push(
          "## Live Per-Carriage Crowding Snapshot",
          "",
          "| Operator | Route | Dep | Loading | Coaches | Quietest Coach |",
          "| --- | --- | --- | --- | --- | --- |",
        );
        for (const t of trains) {
          const quietest = t.quietestCoach
            ? `Coach ${t.quietestCoach.coachNumber} (${t.quietestCoach.loadingPct}%)`
            : "-";
          lines.push(
            `| ${t.operatorShortName} | [${t.originName} to ${t.destName}](${absoluteUrl(`/crowding/${t.corridorSlug}`)}) | ${t.depTimeHm} | ${t.liveLoadingPct}% | ${t.coachCount} | ${quietest} |`,
          );
        }
        lines.push("");
      }
      lines.push(
        "---",
        "Powered by National Rail Enquiries (Darwin PushPort) & TfL Open Data (NUMBAT).",
      );
      return markdownResponse(lines.join("\n"), {
        cacheControl: "public, s-maxage=60, stale-while-revalidate=180",
      });
    }

    if (cleanPath === "/crowding") {
      const hub = await getCrowdingHubData("all");
      const lines = [
        "# UK Train & Carriage Crowding Hub",
        "",
        `Canonical URL: ${absoluteUrl("/crowding")}`,
        "",
        "Live train loading telemetry across UK rail operators.",
        "",
      ];
      if (hub.activePerCarriageTrains.length > 0) {
        lines.push(
          "## Active Per-Carriage Trains",
          "",
          "| Operator | Route | Loading | Coaches | Weighed At |",
          "| --- | --- | --- | --- | --- |",
        );
        for (const t of hub.activePerCarriageTrains.slice(0, 12)) {
          lines.push(
            `| ${t.operatorShortName} | ${t.originName} to ${t.destName} | ${t.liveLoadingPct}% | ${t.coachCount} | ${t.weighedAtName ?? "-"} |`,
          );
        }
        lines.push("");
      }
      if (hub.operatorStats.length > 0) {
        lines.push(
          "## Operator Coverage (7 days)",
          "",
          "| Operator | Tier | Runs (7d) | Stops w/ Loading | Avg Loading |",
          "| --- | --- | --- | --- | --- |",
        );
        for (const op of hub.operatorStats.slice(0, 20)) {
          lines.push(
            `| ${op.name} | ${op.tier} | ${op.runs7d.toLocaleString("en-GB")} | ${op.stopsWithLoading7d.toLocaleString("en-GB")} | ${op.avgPct != null ? `${op.avgPct}%` : "-"} |`,
          );
        }
        lines.push("");
      }
      lines.push(
        "---",
        "Powered by National Rail Enquiries (Darwin PushPort) & TfL Open Data (NUMBAT).",
      );
      return markdownResponse(lines.join("\n"), {
        cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
      });
    }

    const crowdingMatch = /^\/crowding\/([^/]+)$/.exec(cleanPath);
    if (crowdingMatch) {
      const slug = safeDecode(crowdingMatch[1]);
      const resolved = resolveCorridorFromSlug(slug);
      if (!resolved) {
        return markdownResponse(
          `# 404 Not Found\n\nCorridor \`${slug}\` was not found.`,
          { status: 404, cacheControl: "public, max-age=300" },
        );
      }
      const canonicalSlug = buildCorridorSlug(
        resolved.from.name,
        resolved.to.name,
      );
      const fromCode = resolved.from.crs ?? resolved.from.tiploc;
      const toCode = resolved.to.crs ?? resolved.to.tiploc;
      const live = await getCorridorLiveOnlyTrips({
        fromQuery: fromCode,
        toQuery: toCode,
        limit: 12,
      });
      const lines = [
        `# ${resolved.from.name} to ${resolved.to.name} — Live Train Crowding`,
        "",
        `Canonical URL: ${absoluteUrl(`/crowding/${canonicalSlug}`)}`,
        "",
        `Live per-carriage crowding and upcoming departures from ${resolved.from.name} (${fromCode}) to ${resolved.to.name} (${toCode}).`,
        "",
      ];
      if (live && live.trips.length > 0) {
        lines.push(
          "## Upcoming & Live Services",
          "",
          "| Dep | Operator | Platform | Status | Delay | Loading | Coaches |",
          "| --- | --- | --- | --- | --- | --- | --- |",
        );
        for (const t of live.trips.slice(0, 12)) {
          const pct =
            t.liveWholeTrainPct ??
            t.completedWholeTrainPct ??
            t.historicalWholeTrainPct;
          const pctLabel = pct != null ? `${pct}%` : "-";
          const delayLabel = t.isCancelled
            ? "Cancelled"
            : t.depDelayMin != null && t.depDelayMin > 0
              ? `+${t.depDelayMin}m`
              : "On time";
          lines.push(
            `| ${t.depTimeHm} | ${t.operatorShortName} | ${t.depPlatform ?? "-"} | ${t.status} | ${delayLabel} | ${pctLabel} | ${t.carriageCount ?? "-"} |`,
          );
        }
        lines.push("");
      } else {
        lines.push("No live services currently listed for this corridor window.", "");
      }
      lines.push(
        "---",
        "Powered by National Rail Enquiries (Darwin PushPort).",
      );
      return markdownResponse(lines.join("\n"), {
        cacheControl: "public, s-maxage=60, stale-while-revalidate=180",
      });
    }

    const stationMatch = /^\/station\/([^/]+)$/.exec(cleanPath);
    if (stationMatch) {
      const code = safeDecode(stationMatch[1]);
      const [profile, crowding] = await Promise.all([
        getStationProfile(code, "30d"),
        getStationCrowdingDetail({ stationQuery: code }),
      ]);
      if (!profile) {
        return markdownResponse(
          `# 404 Not Found\n\nStation \`${code}\` was not found.`,
          { status: 404, cacheControl: "public, max-age=300" },
        );
      }
      const codeLabel = profile.station.crs ?? profile.station.tiploc;
      const lines = [
        `# ${profile.station.name} (${codeLabel}) — Station Crowding & Departures`,
        "",
        `Canonical URL: ${absoluteUrl(`/station/${codeLabel}`)}`,
        "",
        "## 30-Day Summary",
        "",
        `- **Total Calls:** ${profile.summary.totalCalls.toLocaleString("en-GB")}`,
        `- **Avg Calls / Day:** ${profile.summary.avgCallsPerDay.toLocaleString("en-GB")}`,
        `- **Avg Delay:** ${profile.summary.avgDelayMin}m`,
        `- **Cancellation Rate:** ${profile.summary.cancelRatePct}%`,
      ];
      if (crowding?.livePct != null) {
        lines.push(`- **Live Station Busyness:** ${crowding.livePct}%`);
      }
      if (crowding?.overallAvgPct != null) {
        lines.push(`- **Overall Avg Busyness:** ${crowding.overallAvgPct}%`);
      }
      if (profile.recentCalls.length > 0) {
        lines.push(
          "",
          "## Recent Calls",
          "",
          "| Date | Time | Operator | Route | Platform |",
          "| --- | --- | --- | --- | --- |",
        );
        for (const call of profile.recentCalls.slice(0, 12)) {
          lines.push(
            `| ${call.serviceDate} | ${formatTimeHm(call.scheduledTime)} | ${call.operatorShortName} | ${call.originName} to ${call.destName} | ${call.platform ?? "-"} |`,
          );
        }
      }
      lines.push(
        "",
        "---",
        "Powered by National Rail Enquiries (Darwin PushPort) & TfL Open Data (NUMBAT).",
      );
      return markdownResponse(lines.join("\n"), {
        cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
      });
    }

    const routeMatch = /^\/route\/([^/]+)$/.exec(cleanPath);
    if (routeMatch) {
      const slug = safeDecode(routeMatch[1]);
      const profile = await getRouteProfile(slug, "30d");
      if (!profile) {
        return markdownResponse(
          `# 404 Not Found\n\nRoute \`${slug}\` was not found.`,
          { status: 404, cacheControl: "public, max-age=300" },
        );
      }
      const r = profile.route;
      const lines = [
        `# ${r.originName} to ${r.destName} — Timetable, Delays & Reliability`,
        "",
        `Canonical URL: ${absoluteUrl(`/route/${r.slug}`)}`,
        "",
        "## 30-Day Summary",
        "",
        `- **Primary Operator:** ${profile.primaryOperator.name}`,
        `- **Total Runs:** ${profile.summary.totalRuns.toLocaleString("en-GB")}`,
        `- **On Time (1m / 3m / 5m):** ${profile.summary.onTime1mPct}% / ${profile.summary.onTime3mPct}% / ${profile.summary.onTime5mPct}%`,
        `- **PPM:** ${profile.summary.ppmPct}%`,
        `- **Avg Delay:** ${profile.summary.avgDelayMin}m`,
        `- **Max Delay:** ${profile.summary.maxDelayMin}m`,
        `- **Cancelled Runs:** ${profile.summary.cancelledRuns.toLocaleString("en-GB")}`,
        "",
        "---",
        "Powered by National Rail Enquiries (Darwin PushPort).",
      ];
      return markdownResponse(lines.join("\n"), {
        cacheControl: "public, s-maxage=180, stale-while-revalidate=600",
      });
    }

    return markdownResponse(
      "# Not Found\n\nNo Markdown representation for this path.",
      { status: 404, cacheControl: "public, max-age=300" },
    );
  } catch {
    return markdownResponse(
      "# Temporarily Unavailable\n\nUnable to render Markdown view right now.",
      { status: 503, cacheControl: "no-store" },
    );
  }
}
