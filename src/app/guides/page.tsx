import type { Metadata } from "next";
import Link from "next/link";
import { RAIL_GUIDES } from "@/lib/rail/guides";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

const GUIDES_TITLE = "UK Rail Guides: Crowding, Delay Repay & Punctuality";
const GUIDES_DESCRIPTION =
  "Plain-English guides to UK train and carriage crowding, avoiding peak crush hours, Delay Repay claims, PPM punctuality metrics, delay reason codes, and rolling stock.";

export const metadata: Metadata = {
  title: GUIDES_TITLE,
  description: GUIDES_DESCRIPTION,
  alternates: { canonical: "/guides" },
  ...buildSocialMetadata({
    title: GUIDES_TITLE,
    description: GUIDES_DESCRIPTION,
    url: "/guides",
  }),
};

export default function GuidesIndexPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/") },
      {
        "@type": "ListItem",
        position: 2,
        name: "Guides",
        item: absoluteUrl("/guides"),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <header className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--text-primary)]">
            Home
          </Link>
          <span>/</span>
          <span className="text-[var(--text-primary)]">Guides</span>
        </div>
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          UK Rail Guides
        </h1>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Plain-English guides to per-carriage crowding, peak commuter patterns,
          Delay Repay compensation, punctuality metrics, and rolling stock
          formations—backed by National Rail Darwin, Network Rail Consist, and
          TfL Open Data.
        </p>
      </header>

      <section
        aria-label="Guides list"
        className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]"
      >
        {RAIL_GUIDES.map((guide) => (
          <article key={guide.slug} className="py-5">
            <Link
              href={`/guides/${guide.slug}`}
              className="group block space-y-1.5 transition-opacity hover:opacity-80"
            >
              <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <span>{guide.category}</span>
                <span>·</span>
                <span>{guide.readingTime}</span>
              </div>
              <h2 className="font-serif text-lg font-semibold leading-snug text-[var(--text-primary)] group-hover:underline">
                {guide.title}
              </h2>
              <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
                {guide.description}
              </p>
            </Link>
          </article>
        ))}
      </section>
    </div>
  );
}
