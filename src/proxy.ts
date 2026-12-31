import { NextResponse, type NextRequest } from "next/server";
import {
  isMarkdownNegotiablePath,
  prefersMarkdown,
} from "@/lib/markdown/contentNegotiation";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const markdownEligible = isMarkdownNegotiablePath(pathname);

  if (
    markdownEligible &&
    (request.method === "GET" || request.method === "HEAD") &&
    prefersMarkdown(request.headers.get("accept"))
  ) {
    const mdUrl = request.nextUrl.clone();
    mdUrl.pathname = "/api/markdown";
    mdUrl.search = "";
    mdUrl.searchParams.set("path", pathname);
    const mdRes = NextResponse.rewrite(mdUrl);
    mdRes.headers.set("Vary", "Accept");
    return mdRes;
  }

  const res = NextResponse.next();
  if (markdownEligible) {
    res.headers.append("Vary", "Accept");
  }
  return res;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|icons|sitemap|og-image|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|css|js|mjs|map|woff|woff2|ttf|eot|txt|xml|json|webmanifest)$).*)",
  ],
};
