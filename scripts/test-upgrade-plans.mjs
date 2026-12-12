import assert from "node:assert/strict";
import { test } from "node:test";
import { CREDIT_EXPLANATION, describePlanTier, upgradePlans } from "../app/_lib/upgrade-plans.ts";

test("credit usage hint stays consistent", () => {
  assert.equal(CREDIT_EXPLANATION, "1 credit per 10 seconds of generation.");
});

test("monthly and yearly plan choices update the credits and preview price together", () => {
  const [creator, pro] = upgradePlans;
  assert.equal(describePlanTier(creator, "yearly", 0).priceLabel, "₹490");
  assert.equal(describePlanTier(creator, "monthly", 0).priceLabel, "₹999");
  assert.equal(describePlanTier(pro, "yearly", 2).creditsLabel, "60,000 credits / year");
  assert.equal(describePlanTier(pro, "yearly", 2).priceLabel, "₹1,402");
  assert.equal(describePlanTier(pro, "monthly", 2).priceLabel, "₹2,860");
  assert.equal(describePlanTier(pro, "monthly", 2).featureCreditLabel, "5,000 Credits · ~1,250 AI Videos");
  assert.equal(describePlanTier(pro, "yearly", -1).monthlyPrice, 1068);
});
