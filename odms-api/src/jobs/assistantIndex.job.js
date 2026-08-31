import prisma from '../config/database.js';
import config from '../config/index.js';
import { isAssistantConfigured } from '../config/anthropic.js';
import indexService from '../services/assistant/index.service.js';

/**
 * Company Assistant — nightly incremental indexing.
 *
 * Keeps the assistant's knowledge current without any manual step: newly
 * uploaded documents and newly published policies become answerable overnight,
 * and content whose hash is unchanged is skipped, so a settled organisation
 * costs almost nothing to re-run.
 *
 * Deliberately conservative, because it shares a box with live traffic:
 * organisations are processed one at a time, and a failure in one is logged and
 * stepped over rather than aborting the run.
 */
export const runAssistantIndexing = async ({ force = false } = {}) => {
  // No key means the feature is off; there is no point building an index that
  // nothing can query.
  if (!isAssistantConfigured()) return { skipped: 'not_configured' };
  if (!config.assistant.indexJobEnabled) return { skipped: 'disabled' };

  const startedAt = Date.now();
  const organizations = await prisma.organization.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
  });

  const totals = { organizations: 0, indexed: 0, skipped: 0, failed: 0, chunks: 0, purged: 0 };

  for (const org of organizations) {
    try {
      const summary = await indexService.indexOrganization(org.id, { force });
      totals.organizations += 1;
      totals.indexed += summary.indexed;
      totals.skipped += summary.skipped;
      totals.failed += summary.failed;
      totals.chunks += summary.chunks;
      totals.purged += summary.purged;

      // Only log organisations where something actually changed, so the nightly
      // log stays readable on a platform with many tenants.
      if (summary.indexed || summary.failed || summary.purged) {
        console.info(
          `[assistant] indexed org=${org.id} indexed=${summary.indexed} skipped=${summary.skipped} ` +
            `empty=${summary.empty} unsupported=${summary.unsupported} failed=${summary.failed} ` +
            `chunks=${summary.chunks} purged=${summary.purged}`,
        );
      }
    } catch (error) {
      totals.failed += 1;
      console.error(`[assistant] indexing failed for org ${org.id}: ${error.message}`);
    }
  }

  totals.tookMs = Date.now() - startedAt;
  console.info(
    `[assistant] nightly indexing finished: ${totals.organizations} organisations, ` +
      `${totals.indexed} sources indexed, ${totals.chunks} chunks written, ${totals.purged} purged ` +
      `(${totals.tookMs} ms)`,
  );
  return totals;
};

export default { runAssistantIndexing };
