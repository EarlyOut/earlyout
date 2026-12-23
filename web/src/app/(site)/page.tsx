import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import "./home.css";
import { DiscountBoard, FundsBoard, StepVisual } from "@/components/home/HomeBoards";
import { HomeHero } from "@/components/home/HomeHero";
import { buttonClass } from "@/components/ui/buttonClass";
import { JsonLd } from "@/components/JsonLd";
import { COPY } from "@/lib/copy";

// Title, description and image come from the root layout.
export const metadata: Metadata = { alternates: { canonical: "/" } };

const H = COPY.home;
const BUILT_ON = ["Arc", "Circle USDC", "Circle Wallets", "Chainlink"];

export default function Landing() {
  const ways = [
    { href: "/holders", ...H.audiences.holders },
    { href: "/liquidity", ...H.audiences.liquidity },
    { href: "/platforms", ...H.audiences.platforms },
  ];
  const tones = { BUY: "is-buy", REFUSE: "is-refuse", HALT: "is-halt" } as const;

  return (
    <div className="home">
      <JsonLd />
      <HomeHero />

      <div className="built">
        <div className="wrap">
          <span>{H.hero.builtOn}</span>
          {BUILT_ON.map((n) => (
            <b key={n}>{n}</b>
          ))}
        </div>
      </div>

      <section className="sec" aria-labelledby="problem-title">
        <div className="wrap problem">
          <h2 id="problem-title">{H.problem.title}</h2>
          <ul className="facts">
            {H.problem.points.map((p) => (
              <li key={p.title}>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 0 }} aria-labelledby="flow-title">
        <div className="wrap">
          <div className="head">
            <h2 id="flow-title">{H.flow.title}</h2>
            <p className="lede">{H.flow.lede}</p>
          </div>
          <ol className="steps">
            {H.flow.steps.map((s, i) => (
              <li key={s.title} className="step">
                <div className="step__shot">
                  <StepVisual step={i as 0 | 1 | 2} />
                </div>
                <span className="step__n" aria-hidden>
                  {i + 1}
                </span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="panel" aria-labelledby="funds-title">
        <div className="wrap">
          <div className="head head--split">
            <h2 id="funds-title">{H.funds.title}</h2>
            <p className="lede">{H.funds.lede}</p>
          </div>
          <FundsBoard />
        </div>
      </section>

      <section className="sec" aria-labelledby="pricing-title">
        <div className="wrap">
          <div className="head head--split">
            <h2 id="pricing-title">{H.pricing.title}</h2>
            <p className="lede">{H.pricing.lede}</p>
          </div>
          <DiscountBoard />
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 0 }} aria-labelledby="controls-title">
        <div className="wrap">
          <div className="head">
            <h2 id="controls-title">{H.controls.title}</h2>
          </div>
          <ul className="answers">
            {H.controls.rows.map((r) => (
              <li key={r.verdict} className={`answer ${tones[r.verdict as keyof typeof tones]}`}>
                <b>{r.verdict}</b>
                <p>{r.body}</p>
                <small>{r.note}</small>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 0 }} aria-labelledby="ways-title">
        <div className="wrap">
          <div className="head">
            <h2 id="ways-title">{H.audiences.title}</h2>
          </div>
          <ul className="ways">
            {ways.map((w) => (
              <li key={w.href}>
                <Link href={w.href}>
                  <h3>{w.title}</h3>
                  <p>{w.body}</p>
                  <span>
                    {w.cta} <ArrowRight size={16} aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="close" aria-labelledby="close-title">
        <div className="field" aria-hidden />
        <div className="wrap">
          <h2 id="close-title">{H.closing.title}</h2>
          <p className="lede">{H.closing.lede}</p>
          <div className="hero__cta">
            <Link href="/sell" className={buttonClass("primary", "lg")}>
              {H.closing.cta}
            </Link>
            <Link href="/vault" className="btn-quiet">
              {H.hero.doors.lp.cta}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
