import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TrackedLink } from "@/components/TrackedLink";
import { getGuideBySlug, RAIL_GUIDES } from "@/lib/rail/guides";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export function generateStaticParams() {
  return RAIL_GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) return { title: "Guide Not Found" };

  const canonical = `/guides/${guide.slug}`;
  return {
    title: guide.title,
    description: guide.description,
    alternates: { canonical },
    ...buildSocialMetadata({
      title: guide.title,
      description: guide.description,
      url: canonical,
      type: "article",
    }),
  };
}

export default async function GuideDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const relatedGuides = RAIL_GUIDES.filter((g) => g.slug !== guide.slug).slice(
    0,
    3,
  );

  const breadcrumbJsonLd = {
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
      {
        "@type": "ListItem",
        position: 3,
        name: guide.title,
        item: absoluteUrl(`/guides/${guide.slug}`),
      },
    ],
  };

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    datePublished: guide.publishedAt,
    dateModified: guide.updatedAt,
    mainEntityOfPage: absoluteUrl(`/guides/${guide.slug}`),
    publisher: {
      "@type": "Organization",
      name: "raily.co.uk",
      url: absoluteUrl("/"),
    },
  };

  return (
    <article className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(articleJsonLd) }}
      />

      <header className="space-y-2.5 border-b border-[var(--border-subtle)] pb-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--text-primary)]">
            Home
          </Link>
          <span>/</span>
          <Link href="/guides" className="hover:text-[var(--text-primary)]">
            Guides
          </Link>
          <span>/</span>
          <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-primary)]">
            {guide.category}
          </span>
        </div>

        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          {guide.title}
        </h1>

        <p className="font-mono text-xs text-[var(--text-muted)]">
          {guide.readingTime} · Updated {guide.updatedAt}
        </p>

        <p className="max-w-[68ch] pt-1 text-sm leading-relaxed text-[var(--text-muted)]">
          {guide.intro}
        </p>
      </header>

      {guide.relatedLinks[0] ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-5 text-sm">
          <span className="text-[var(--text-muted)]">
            {guide.relatedLinks[0].description}
          </span>
          <TrackedLink
            href={guide.relatedLinks[0].href}
            eventName="guide_cta_click"
            eventParams={{
              guide: guide.slug,
              target: guide.relatedLinks[0].href,
              placement: "top",
            }}
            className="shrink-0 font-medium text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75"
          >
            {guide.relatedLinks[0].label} →
          </TrackedLink>
        </div>
      ) : null}

      <div className="space-y-7">
        {guide.sections.map((section) => (
          <section key={section.heading} className="space-y-3">
            <h2 className="font-serif text-lg font-semibold">
              {section.heading}
            </h2>
            {section.paragraphs.map((paragraph, idx) => (
              <p
                key={idx}
                className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]"
              >
                {paragraph}
              </p>
            ))}
            {section.bullets && section.bullets.length > 0 ? (
              <ul className="max-w-[68ch] list-disc space-y-2 pl-5 pt-1 text-sm leading-relaxed text-[var(--text-muted)]">
                {section.bullets.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>

      {guide.relatedLinks.length > 0 ? (
        <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
          <h2 className="font-serif text-base font-semibold">
            Related Tools &amp; References
          </h2>
          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {guide.relatedLinks.map((link) => (
              <TrackedLink
                key={link.href}
                href={link.href}
                eventName="guide_cta_click"
                eventParams={{
                  guide: guide.slug,
                  target: link.href,
                  placement: "bottom",
                }}
                className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm transition-opacity hover:opacity-75"
              >
                <span className="font-medium text-[var(--text-primary)] underline underline-offset-4">
                  {link.label}
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {link.description}
                </span>
              </TrackedLink>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-base font-semibold">
            More UK Rail Guides
          </h2>
          <Link
            href="/guides"
            className="text-xs font-medium text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-primary)]"
          >
            View all →
          </Link>
        </div>
        <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {relatedGuides.map((other) => (
            <Link
              key={other.slug}
              href={`/guides/${other.slug}`}
              className="flex flex-wrap items-baseline justify-between gap-2 py-3 transition-opacity hover:opacity-75"
            >
              <span className="font-serif text-sm font-semibold text-[var(--text-primary)]">
                {other.title}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                {other.category}
              </span>
            </Link>
          ))}
        </div>
      </section>
    </article>
  );
}
