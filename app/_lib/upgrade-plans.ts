export const CREDIT_EXPLANATION = "1 credit per 10 seconds of generation.";

export type BillingPeriod = "monthly" | "yearly";
type Tier = { credits: number; monthlyPrice: number };
export type UpgradePlan = {
  id: "creator" | "pro";
  name: string;
  recommended?: boolean;
  tiers: Record<BillingPeriod, readonly Tier[]>;
  features: readonly string[];
};

export const upgradePlans: readonly UpgradePlan[] = [
  {
    id: "creator",
    name: "Creator",
    tiers: {
      yearly: [{ credits: 6000, monthlyPrice: 490 }, { credits: 12000, monthlyPrice: 656 }],
      monthly: [{ credits: 500, monthlyPrice: 999 }, { credits: 1000, monthlyPrice: 1339 }],
    },
    features: [
      "No watermark",
      "Unlimited Auto Subtitles",
      "Full audio & video catalog",
      "15+ AI tools to make studio-quality videos",
      "Unlimited clips / day in Gen-AI Studio",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    recommended: true,
    tiers: {
      yearly: [
        { credits: 18000, monthlyPrice: 1068 }, { credits: 45000, monthlyPrice: 1235 },
        { credits: 60000, monthlyPrice: 1402 }, { credits: 105000, monthlyPrice: 1902 },
        { credits: 180000, monthlyPrice: 2735 },
      ],
      monthly: [
        { credits: 1500, monthlyPrice: 2180 }, { credits: 3750, monthlyPrice: 2520 },
        { credits: 5000, monthlyPrice: 2860 }, { credits: 8750, monthlyPrice: 3881 },
        { credits: 15000, monthlyPrice: 5581 },
      ],
    },
    features: [
      "Everything in Creator +",
      "Multiple Brand Kits",
      "Translate to 50+ Languages",
      "Unlimited videos in Gen-AI Studio",
    ],
  },
];

const amount = new Intl.NumberFormat("en-US");
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export const formatCredits = (value: number) => amount.format(value);
export const formatPlanPrice = (value: number) => rupees.format(value);

export function describePlanTier(plan: UpgradePlan, period: BillingPeriod, tierIndex: number) {
  const tier = plan.tiers[period][tierIndex] ?? plan.tiers[period][0];
  const frequency = period === "yearly" ? "year" : "month";
  return {
    ...tier,
    priceLabel: formatPlanPrice(tier.monthlyPrice),
    creditsLabel: `${formatCredits(tier.credits)} credits / ${frequency}`,
    featureCreditLabel: `${formatCredits(tier.credits)} Credits · ~${formatCredits(tier.credits / 4)} AI Videos`,
    billingLabel: `billed ${period}`,
  };
}
