/**
 * SoftwareWatch — Phase 7: durable rollup job.
 *
 * Snapshots per-tenant + platform metrics into sw_rollups and UPSERTs so history
 * accrues month over month. On-demand endpoints stay primary; rollups are the
 * durable history + computed_at source. Starts with active_users and MRR.
 *
 * dimension = tenant id for the per-tenant variant, or 'platform' for the
 * aggregate. platform value = sum of the per-tenant parts (no fabrication).
 */
import prisma from '../config/database.js';
import { toMonthly } from './contract.js';

const periodKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

export async function runSoftwareWatchRollups(now = new Date()) {
  const period = periodKey(now);
  const granularity = 'month';

  const upsert = (metric, dimension, value) => prisma.swRollup.upsert({
    where: { metric_dimension_period_granularity: { metric, dimension, period, granularity } },
    update: { value, computedAt: now },
    create: { metric, dimension, period, granularity, value, computedAt: now },
  });

  // --- active_users per tenant ---
  const seats = await prisma.user.groupBy({
    by: ['orgId'], where: { status: 'active' }, _count: { _all: true },
  });

  // --- MRR per tenant (active paying, normalised to USD) ---
  const [orgs, plans] = await Promise.all([
    prisma.organization.findMany({
      where: { subscriptionStatus: 'active', subscriptionPlan: { notIn: ['free', null] } },
      select: { id: true, subscriptionPlan: true, billingCycle: true },
    }),
    prisma.plan.findMany(),
  ]);
  const byKey = Object.fromEntries(plans.map((p) => [p.key, p]));

  const ops = [];
  let platformUsers = 0;
  let platformMrr = 0;

  for (const s of seats) {
    ops.push(upsert('active_users', s.orgId, s._count._all));
    platformUsers += s._count._all;
  }
  for (const o of orgs) {
    const p = byKey[o.subscriptionPlan];
    if (!p) continue;
    const mrr = o.billingCycle === 'yearly'
      ? toMonthly(p.yearlyPriceUSD || 0, 'yearly')
      : (p.monthlyPriceUSD || 0);
    ops.push(upsert('mrr', o.id, mrr));
    platformMrr += mrr;
  }
  ops.push(upsert('active_users', 'platform', platformUsers));
  ops.push(upsert('mrr', 'platform', platformMrr));

  await Promise.all(ops);
  return { period, metrics: ['active_users', 'mrr'], tenants: seats.length, platformUsers, platformMrr };
}
