import { ArrowLeft, Check, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { describePlanTier, formatCredits, upgradePlans, type BillingPeriod, type UpgradePlan } from "../_lib/upgrade-plans";
import { ModalSurface } from "./dialog";
import { Dropdown } from "./dropdown";

const neutralButton = "rounded-full bg-surface px-3 text-[13px]/4 font-medium text-ink transition-colors hover:bg-stone-200";
const enterpriseFeatures = "Playground Credits, Central team management, Review mode, Privacy controls, Account manager…";

function PlanColumn({ plan, period, index, onTier, onUpgrade }: {
  plan: UpgradePlan;
  period: BillingPeriod;
  index: number;
  onTier: (index: number) => void;
  onUpgrade: () => void;
}) {
  const id = `plan-${plan.id}`;
  const tier = describePlanTier(plan, period, index);
  const features = plan.id === "pro"
    ? [...plan.features.slice(0, 3), period === "yearly" ? "Up to 144 hr/yr with Credits" : "Up to 12 hr/mo with Credits", ...plan.features.slice(3)]
    : plan.features;

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="min-w-0">
      <div className="flex min-h-7 items-center gap-2">
        <h3 id={`${id}-heading`} className="text-2xl/7 font-semibold">{plan.name}</h3>
        {plan.recommended && <span className="rounded-sm bg-brand px-1 py-0.5 text-[11px]/4 font-medium text-brand-ink">Recommended</span>}
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-1 text-[15px]/6 text-muted"><strong className="text-lg/6 font-semibold text-ink">{tier.priceLabel}</strong> per user / month</p>
      <p className={`mt-1 text-[13px]/4 text-muted ${period === "monthly" ? "invisible" : ""}`} aria-hidden={period === "monthly"}>{tier.billingLabel}</p>
      <button id={`${id}-select`} type="button" aria-label={`Upgrade to ${plan.name}`} onClick={onUpgrade}
        className={`mt-[18px] flex h-10 w-full items-center justify-center rounded-full text-[13px]/4 font-semibold transition-colors ${plan.recommended ? "bg-brand text-brand-ink hover:bg-brand-hover" : "bg-surface hover:bg-stone-200"}`}>
        Upgrade
      </button>
      <Dropdown id={`${id}-credits`} className="mt-2" label={`${plan.name} credit allowance`} value={index} onChange={onTier}
        options={plan.tiers[period].map(({ credits }, tierIndex) => {
          const label = `${formatCredits(credits)} credits`;
          return { value: tierIndex, label, displayLabel: `${label} / ${period === "yearly" ? "year" : "month"}` };
        })} />
      <ul aria-label={`${plan.name} features`} className="mt-7 space-y-2.5 text-xs/4 text-muted">
        <li className="flex items-start gap-2"><Sparkles size={15} aria-hidden="true" className="shrink-0" />{tier.featureCreditLabel}</li>
        {features.map((feature, i) => <li key={feature} className="flex items-start gap-2">
          {plan.id === "pro" && i === 0 ? <ArrowLeft size={14} aria-hidden="true" className="shrink-0" /> : <Check size={14} aria-hidden="true" className="shrink-0" />}
          {feature}
        </li>)}
      </ul>
    </section>
  );
}

export function UpgradeModal({ onClose }: { onClose: () => void }) {
  const titleId = "upgrade-plan-dialog-title";
  const [period, setPeriod] = useState<BillingPeriod>("yearly");
  const [tiers, setTiers] = useState({ creator: 0, pro: 0 });
  const [review, setReview] = useState<UpgradePlan | "enterprise" | null>(null);
  const yearly = period === "yearly";
  const chosen = review && review !== "enterprise" ? describePlanTier(review, period, tiers[review.id]) : null;

  return (
    <ModalSurface id="upgrade-dialog" labelledBy={titleId} onClose={onClose}
      className="max-h-[calc(100dvh-1.5rem)] w-[min(850px,calc(100%-1.5rem))] rounded-[20px]! border border-ink bg-white shadow-[0_18px_55px_#0002] backdrop:backdrop-blur-[2px] motion-safe:animate-[auth-appear_160ms_ease-out] sm:max-h-[calc(100dvh-2rem)]">
      <div className="relative px-5 pt-10 pb-6 sm:px-9 sm:pt-12 sm:pb-8 lg:px-14">
        <button id="upgrade-close" type="button" onClick={onClose} aria-label="Close upgrade plans" className="absolute top-3 right-3 grid size-7 place-items-center rounded-sm text-stone-600 hover:bg-surface"><X size={16} aria-hidden="true" /></button>
        <h2 id={titleId} className="text-center text-[22px]/8 font-medium sm:text-2xl/8">{review === "enterprise" ? "Enterprise" : review ? `Upgrade to ${review.name}` : "Upgrade My Workspace"}</h2>
        {review ? (
          <div id="upgrade-review" className="mx-auto mt-7 max-w-md space-y-4 text-sm">
            {chosen && <div className="rounded-xl bg-surface px-4 py-3">
              <p className="font-semibold">{chosen.priceLabel} per user / month</p>
              <p className="mt-1 text-xs text-muted">{chosen.billingLabel} · {chosen.creditsLabel}</p>
            </div>}
            {review === "enterprise" && <p className="text-muted">{enterpriseFeatures.replace("…", ".")}</p>}
            <p role="status" className="text-muted">{review === "enterprise" ? "Airveek doesn’t have an Enterprise sales channel yet." : "This is a plan preview. Checkout isn’t available yet, and you haven’t been charged."}</p>
            <button id="upgrade-return-to-plans" type="button" autoFocus onClick={() => setReview(null)} className={`${neutralButton} min-h-9`}>Back to plans</button>
          </div>
        ) : (
          <>
            <div role="group" aria-label="Billing period" className="mt-7 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]/4 sm:mt-8">
              <button id="annual-billing" type="button" role="switch" aria-label="Pay yearly" aria-checked={yearly} onClick={() => setPeriod(yearly ? "monthly" : "yearly")}
                className="inline-flex items-center gap-2 rounded-full text-left">
                <span className={yearly ? "text-muted" : "font-semibold"}>Pay monthly</span>
                <span aria-hidden="true" className="flex h-4 w-7 shrink-0 items-center rounded-full bg-ink p-0.5">
                  <span className={`size-3 rounded-full bg-white motion-safe:transition-transform ${yearly ? "translate-x-3" : "translate-x-0"}`} />
                </span>
                <span className={yearly ? "font-semibold" : "text-muted"}>Pay yearly</span>
              </button>
              <span className="text-[#5b940f]">Save up to 51%</span>
            </div>
            <div className="mt-7 grid gap-8 sm:mt-8 sm:grid-cols-2 lg:gap-12 lg:pr-[18px]">
              {upgradePlans.map((plan) => <PlanColumn key={plan.id} plan={plan} period={period} index={tiers[plan.id]}
                onTier={(index) => setTiers((current) => ({ ...current, [plan.id]: index }))} onUpgrade={() => setReview(plan)} />)}
            </div>
            <div id="enterprise-plan" className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-stone-300 pt-6 sm:flex-nowrap sm:pt-8">
              <p className="min-w-0 text-[13px]/4 text-muted sm:truncate"><strong className="font-semibold text-ink">Enterprise</strong><span className="mx-2" aria-hidden="true">·</span><span title={enterpriseFeatures}>{enterpriseFeatures}</span></p>
              <button id="upgrade-contact-sales" type="button" onClick={() => setReview("enterprise")} className={`${neutralButton} h-8 shrink-0 whitespace-nowrap`}>Contact Sales</button>
            </div>
            <p className="mt-3 text-[11px]/4 text-stone-500">Preview pricing. Checkout isn’t available yet.</p>
          </>
        )}
      </div>
    </ModalSurface>
  );
}
