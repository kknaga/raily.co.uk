import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
    <article className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(articleJsonLd) }}
      />

      <header className="space-y-3 border-b-2 border-[var(--border-strong)] pb-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--text-primary)]">
            Home
          </Link>
          <span>/</span>
          <Link href="/guides" className="hover:text-[var(--text-primary)]">
            Guides
          </Link>
          <span>/</span>
          <span className="font-semibold text-[var(--rail-blue)]">
            {guide.category}
          </span>
        </div>

        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          {guide.title}
        </h1>

        <p className="text-xs text-[var(--text-muted)]">
          {guide.readingTime} · Updated {guide.updatedAt}
        </p>

        <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-muted)]">
          {guide.intro}
        </p>
      </header>

      <div className="space-y-6">
        {guide.sections.map((section) => (
          <section
            key={section.heading}
            className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7"
          >
            <h2 className="font-serif text-xl font-semibold">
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
        <section className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--rail-blue)] bg-[var(--bg-surface)] p-6">
          <h2 className="font-serif text-lg font-semibold">
            Related Tools &amp; References
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {guide.relatedLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3.5 transition-colors hover:border-[var(--rail-blue)]"
              >
                <div className="text-sm font-semibold text-[var(--rail-blue)]">
                  {link.label} →
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  {link.description}
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-4 border-t border-[var(--border-subtle)] pt-6">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold">More UK Rail Guides</h2>
          <Link
            href="/guides"
            className="text-xs font-medium text-[var(--rail-blue)] hover:underline"
          >
            View all guides →
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {relatedGuides.map((other) => (
            <Link
              key={other.slug}
              href={`/guides/${other.slug}`}
              className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)]"
            >
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rail-blue)]">
                {other.category}
              </span>
              <h3 className="mt-1 font-serif text-sm font-semibold leading-snug text-[var(--text-primary)]">
                {other.title}
              </h3>
            </Link>
          ))}
        </div>
      </section>
    </article>
  );
}
