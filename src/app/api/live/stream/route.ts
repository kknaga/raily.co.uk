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
      return { kind: "corridor", fromCode, toCode };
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
  if (!hub.canAccept()) {
    return new Response(
      JSON.stringify({ error: "Too many live stream subscribers" }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const clientHash = searchParams.get("v")?.trim() ?? "";
  const initial = await fetchTopicPayload(spec);
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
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
        enqueueRaw(`: keepalive\n\n`);
      };

      if (clientHash && clientHash === initial.hash) {
        sendEvent("ready", JSON.stringify({ unchanged: true, hash: initial.hash }));
      } else {
        sendEvent("update", JSON.stringify(initial.data));
      }

      unsubscribe = hub.subscribe(spec, initial.hash, sendEvent, sendKeepalive);

      request.signal.addEventListener("abort", () => {
        closed = true;
        unsubscribe?.();
        unsubscribe = null;
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      });
    },
    cancel() {
      closed = true;
      unsubscribe?.();
      unsubscribe = null;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
