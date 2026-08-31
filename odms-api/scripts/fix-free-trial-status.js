/**
 * Fix free-plan organisations that are incorrectly in "trial" status.
 *
 * The free plan is free forever — it has no trial. Historically every
 * self-registered org was marked `trial` regardless of plan, so free-plan
 * orgs ended up as `trial`, which made the Revenue Dashboard "Free Plan" vs
 * "Free" counts disagree (bug 0013891) and surfaced them in Trial Management.
 *
 * This converts any `plan=free, status=trial` org to `active` and clears its
 * trialEndsAt. Safe to re-run (idempotent).
 *
 * Usage:
 *   node scripts/fix-free-trial-status.js
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const stuck = await prisma.organization.findMany({
    where: { subscriptionPlan: 'free', subscriptionStatus: 'trial' },
    select: { id: true, name: true, slug: true },
  });

  if (stuck.length === 0) {
    console.log('No free-plan orgs are in trial status. Nothing to do.');
    return;
  }

  console.log(`Found ${stuck.length} free-plan org(s) in trial status:`);
  stuck.forEach((o) => console.log(`  - ${o.name} (${o.slug})`));

  const result = await prisma.organization.updateMany({
    where: { subscriptionPlan: 'free', subscriptionStatus: 'trial' },
    data: { subscriptionStatus: 'active', trialEndsAt: null },
  });

  console.log(`Updated ${result.count} org(s): trial → active, trialEndsAt cleared.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
