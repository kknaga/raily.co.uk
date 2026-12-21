import {
  fetchTopicPayload,
  getLiveStreamHub,
  type LiveTopicSpec,
} from "@/lib/live-stream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function parseSpec(searchParams: URLSearchParams): LiveTopicSpec | null {
  const trips = searchParams.get("trips")?.trim();
  if (trips) {
    return { kind: "trips", raw: trips };
  }
  const rid = searchParams.get("rid")?.trim();
  if (rid) {
    return {
      kind: "trip",
      ridOrUid: rid,
      fromCode: searchParams.get("from")?.trim() || undefined,
      toCode: searchParams.get("to")?.trim() || undefined,
    };
  }
  const corridor = searchParams.get("corridor")?.trim();
  if (corridor && corridor.includes(":")) {
    const [fromCode, toCode] = corridor.split(":").map((s) => s.trim());
    if (fromCode && toCode) {
      const mode = searchParams.get("mode")?.trim() === "block" ? "block" : undefined;
      return mode
        ? { kind: "corridor", fromCode, toCode, mode }
        : { kind: "corridor", fromCode, toCode };
    }
  }
  return null;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const spec = parseSpec(searchParams);
  if (!spec) {
    return new Response(
      JSON.stringify({ error: "Missing trips, rid, or corridor query param" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (searchParams.get("snapshot") === "1") {
    try {
      const payload = await fetchTopicPayload(spec);
      return new Response(JSON.stringify(payload.data), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    } catch {
      return new Response(
        JSON.stringify({ error: "Unable to load live snapshot" }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          },
        },
      );
    }
  }

  const hub = getLiveStreamHub();
  if (!hub.canAccept()) {
    return new Response(
      JSON.stringify({ error: "Too many live stream subscribers" }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (request.signal.aborted) {
    return new Response(null, { status: 499 });
  }

  const clientHash = searchParams.get("v")?.trim() ?? "";
  let initial: Awaited<ReturnType<typeof fetchTopicPayload>>;
  try {
    initial = await fetchTopicPayload(spec);
  } catch {
    return new Response(
      JSON.stringify({ error: "Unable to load live stream" }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (request.signal.aborted) {
    return new Response(null, { status: 499 });
  }

  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let onAbort: (() => void) | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (request.signal.aborted) {
        closed = true;
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
        return;
      }

      const enqueueRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
          unsubscribe?.();
          unsubscribe = null;
        }
      };

      const sendEvent = (event: string, data: string) => {
        enqueueRaw(`event: ${event}\ndata: ${data}\n\n`);
      };

      const sendKeepalive = () => {
        enqueueRaw("event: ping\ndata: {}\n\n");
      };

      enqueueRaw("retry: 3000\n\n");
      if (clientHash && clientHash === initial.hash) {
        sendEvent("ready", JSON.stringify({ unchanged: true, hash: initial.hash }));
      } else {
        sendEvent("update", JSON.stringify(initial.data));
      }

      unsubscribe = hub.subscribe(spec, initial.hash, sendEvent, sendKeepalive);

      onAbort = () => {
        closed = true;
        unsubscribe?.();
        unsubscribe = null;
        onAbort = null;
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      };
      request.signal.addEventListener("abort", onAbort, { once: true });
    },
    cancel() {
      closed = true;
      if (onAbort) {
        request.signal.removeEventListener("abort", onAbort);
        onAbort = null;
      }
      unsubscribe?.();
      unsubscribe = null;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
