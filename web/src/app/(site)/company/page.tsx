import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { CloseBand, CTA, PageHeader, Section } from "@/components/site/blocks";
import { LINKEDIN, REPO, STUDIO } from "@/lib/site";
import { COPY } from "@/lib/copy";
import { pageMeta } from "@/lib/pageMeta";

const C = COPY.company;

export const metadata: Metadata = pageMeta({ path: "/company", ...C.meta });

export default function Company() {
  return (
    <>
      <PageHeader eyebrow={C.kicker} title={C.title} lede={C.lede} />
      <Section layout="split" title={C.story.title}>
        <p className="t-lede max-w-2xl text-ink-2">{C.story.body}</p>
      </Section>
      <Section tint layout="split" title={C.mission.title}>
        <p className="t-lede max-w-2xl text-ink-2">{C.mission.body}</p>
      </Section>
      <Section layout="split" title={C.team.title}>
        <ul className="a-card">
          {C.team.members.map((m) => (
            <li key={m.name} className="flex items-baseline justify-between gap-4 border-b border-hairline py-4 last:border-b-0">
              <span className="font-serif text-[1.5rem] leading-tight text-ink">{m.name}</span>
              <span className="t-label">{m.role}</span>
            </li>
          ))}
        </ul>
        <a
          href={LINKEDIN}
          target="_blank"
          rel="noreferrer"
          className="link-underline mt-5 inline-flex items-center gap-1 text-[15px] font-medium text-brand"
        >
          {C.team.linkedin} <ArrowUpRight size={15} aria-hidden />
        </a>
      </Section>
      <CloseBand title={C.open.title} note={COPY.footer.affiliation}>
        <CTA href={REPO}>{C.open.github}</CTA>
        <CTA href={STUDIO} variant="secondary">
          {C.open.studio}
        </CTA>
      </CloseBand>
    </>
  );
}
