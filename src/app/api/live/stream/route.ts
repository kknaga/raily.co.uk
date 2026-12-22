import { getLiveStreamHub, type LiveTopicSpec } from "@/lib/live-stream";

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

  const hub = getLiveStreamHub();
  if (searchParams.get("snapshot") === "1") {
    try {
      const payload = await hub.getTopicPayload(spec, { forceFresh: true });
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

  if (!hub.canAccept()) {
    return new Response(
      JSON.stringify({ error: "Too many live stream subscribers" }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }

  if (request.signal.aborted) {
    return new Response(null, { status: 499 });
  }

  const clientHash = searchParams.get("v")?.trim() ?? "";
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let onAbort: (() => void) | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const cleanup = () => {
        closed = true;
        if (onAbort) {
          request.signal.removeEventListener("abort", onAbort);
          onAbort = null;
        }
        unsubscribe?.();
        unsubscribe = null;
      };

      const closeController = () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      };

      if (request.signal.aborted) {
        closeController();
        return;
      }

      onAbort = () => {
        closeController();
      };
      request.signal.addEventListener("abort", onAbort, { once: true });

      const enqueueRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      const sendEvent = (event: string, data: string) => {
        enqueueRaw(`event: ${event}\ndata: ${data}\n\n`);
      };

      const sendKeepalive = () => {
        enqueueRaw("event: ping\ndata: {}\n\n");
      };

      // Flush SSE headers immediately before awaiting database queries
      enqueueRaw("retry: 3000\n: open\n\n");

      void (async () => {
        try {
          const initial = await hub.getTopicPayload(spec);
          if (closed || request.signal.aborted) return;
          if (clientHash && clientHash === initial.hash) {
            sendEvent("ready", JSON.stringify({ unchanged: true, hash: initial.hash }));
          } else {
            sendEvent("update", JSON.stringify(initial.data));
          }
          if (closed || request.signal.aborted) return;
          unsubscribe = hub.subscribe(
            spec,
            initial.hash,
            sendEvent,
            sendKeepalive,
            initial,
          );
        } catch {
          if (!closed && !request.signal.aborted) {
            sendEvent("stream_error", JSON.stringify({ retry: true }));
            closeController();
          }
        }
      })();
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
      "Cache-Control": "no-store, no-cache, must-revalidate, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
