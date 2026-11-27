import { NextResponse } from "next/server";
import { searchRailEntities } from "@/lib/queries/search";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? "";
  const results = await searchRailEntities(q);
  return NextResponse.json({ results });
}
