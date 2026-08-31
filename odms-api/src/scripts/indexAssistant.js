/**
 * Company Assistant — one-off / operational indexing.
 *
 * Existing documents and policies predate this feature, so they carry no index.
 * Run this once after deploying to make the organisation's EXISTING approved
 * content answerable straight away; after that the nightly job keeps it current.
 *
 * Usage:
 *   npm run assistant:index                  # every active organisation, incremental
 *   npm run assistant:index -- --force       # re-extract everything, ignoring hashes
 *   npm run assistant:index -- --org=<orgId> # a single organisation
 *   npm run assistant:index -- --status --org=<orgId>   # report coverage, change nothing
 *
 * Safe to re-run: unchanged sources are skipped by content hash, and it only
 * ever writes to the two assistant_* collections — no existing data is touched.
 */
import prisma from '../config/database.js';
import { isAssistantConfigured } from '../config/anthropic.js';
import indexService from '../services/assistant/index.service.js';

const parseArgs = (argv) => {
  const args = { force: false, status: false, orgId: null };
  for (const arg of argv.slice(2)) {
    if (arg === '--force') args.force = true;
    else if (arg === '--status') args.status = true;
    else if (arg.startsWith('--org=')) args.orgId = arg.slice('--org='.length);
  }
  return args;
};

const main = async () => {
  const { force, status, orgId } = parseArgs(process.argv);

  if (!isAssistantConfigured()) {
    console.warn(
      'ANTHROPIC_API_KEY is not set. The index can still be built, but the ' +
        'Company Assistant will not answer questions until a key is configured.',
    );
  }

  const organizations = orgId
    ? await prisma.organization.findMany({ where: { id: orgId }, select: { id: true, name: true } })
    : await prisma.organization.findMany({ where: { isActive: true }, select: { id: true, name: true } });

  if (!organizations.length) {
    console.error(orgId ? `No organisation found with id ${orgId}.` : 'No active organisations found.');
    process.exitCode = 1;
    return;
  }

  if (status) {
    for (const org of organizations) {
      const report = await indexService.getIndexStatus(org.id);
      console.log(`\n${org.name} (${org.id})`);
      console.log(`  indexed sources : ${report.indexed}`);
      console.log(`  chunks          : ${report.chunks}`);
      console.log(`  no text found   : ${report.empty}`);
      console.log(`  unsupported     : ${report.unsupported}`);
      console.log(`  failed          : ${report.failed}`);
      console.log(`  not yet indexed : ${report.pendingIndexing}`);
      console.log(`  semantic search : ${report.semanticSearch ? report.embeddingModel : 'off (lexical only)'}`);
      console.log(`  last indexed    : ${report.lastIndexedAt ? report.lastIndexedAt.toISOString() : 'never'}`);
    }
    return;
  }

  console.log(
    `Indexing ${organizations.length} organisation(s)${force ? ' (forced re-extraction)' : ''}...`,
  );

  for (const org of organizations) {
    const started = Date.now();
    try {
      const summary = await indexService.indexOrganization(org.id, { force });
      console.log(
        `${org.name} (${org.id}): ${summary.indexed} indexed, ${summary.skipped} unchanged, ` +
          `${summary.empty} without text, ${summary.unsupported} unsupported, ${summary.failed} failed, ` +
          `${summary.chunks} chunks, ${summary.purged} purged — ${Date.now() - started} ms`,
      );
    } catch (error) {
      console.error(`${org.name} (${org.id}): FAILED — ${error.message}`);
      process.exitCode = 1;
    }
  }
};

main()
  .catch((error) => {
    console.error('Indexing run failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
