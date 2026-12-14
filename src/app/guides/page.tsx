import type { Metadata } from "next";
import Link from "next/link";
import { RAIL_GUIDES } from "@/lib/rail/guides";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

const GUIDES_TITLE = "UK Rail Guides: Delay Repay, Punctuality & Train Data";
const GUIDES_DESCRIPTION =
  "Plain-English guides to UK rail Delay Repay claims, PPM and On-Time punctuality metrics, delay reason codes, train classes, and checking disruptions.";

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
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <header className="space-y-3 border-b-2 border-[var(--border-strong)] pb-5">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--text-primary)]">
            Home
          </Link>
          <span>/</span>
          <span className="text-[var(--text-primary)]">Guides</span>
        </div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          UK Rail Passenger &amp; Data Guides
        </h1>
        <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-muted)]">
          Practical guides explaining how Great Britain rail compensation,
          punctuality metrics, delay reason codes, and rolling stock formations
          work—backed by official National Rail Darwin and Network Rail Consist
          data.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        {RAIL_GUIDES.map((guide) => (
          <article
            key={guide.slug}
            className="flex flex-col justify-between rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 transition-colors hover:border-[var(--border-strong)]"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span className="font-semibold uppercase tracking-wider text-[var(--rail-blue)]">
                  {guide.category}
                </span>
                <span className="font-mono">{guide.readingTime}</span>
              </div>
              <h2 className="font-serif text-xl font-semibold leading-snug">
                <Link
                  href={`/guides/${guide.slug}`}
                  className="hover:text-[var(--rail-blue)] hover:underline"
                >
                  {guide.title}
                </Link>
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                {guide.description}
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]">
              <Link
                href={`/guides/${guide.slug}`}
                className="text-xs font-semibold text-[var(--rail-blue)] hover:underline"
              >
                Read guide →
              </Link>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
