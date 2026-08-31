/**
 * Remove document-deep-link notifications that were delivered to super-admin
 * users before the createNotification guard was added (bug 0005801).
 *
 * These are the stale "Document Expiring Soon" / "Document Expired" /
 * "Document Signed" rows that show up in the Platform Administration
 * notifications list and throw "Document not found" when clicked, because a
 * super admin cannot open another org's document. The code guard in
 * notification.service.js stops NEW ones; this clears the ones already stored.
 *
 * Usage:
 *   node scripts/cleanup-superadmin-doc-notifications.js           # dry run — shows what it WOULD delete
 *   node scripts/cleanup-superadmin-doc-notifications.js --commit  # actually delete
 *
 * SAFETY:
 *   - Targets ONLY notifications whose recipient is a super_admin AND whose
 *     link is a document-detail deep link ("/documents/<id>"). System/billing
 *     notifications and signature-request-list links are left untouched.
 *   - Read-only unless --commit is passed.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const COMMIT = process.argv.includes('--commit');

// Same shape the runtime guard blocks: "/documents/<id>" with no further path.
const isDocumentDeepLink = (link) => typeof link === 'string' && /^\/documents\/[^/]+$/.test(link);

async function main() {
  console.log(COMMIT ? '*** COMMIT MODE — matching notifications WILL be deleted ***\n'
                     : '--- DRY RUN (no --commit) — nothing will be deleted ---\n');

  // All super-admin user ids.
  const superAdmins = await prisma.user.findMany({
    where: { role: { name: 'super_admin' } },
    select: { id: true, email: true, firstName: true, lastName: true },
  });

  if (superAdmins.length === 0) {
    console.log('No super-admin users found. Nothing to do.');
    return;
  }

  const idToUser = new Map(superAdmins.map((u) => [u.id, u]));

  // Candidate notifications for those users (fetched so we can filter links in
  // JS — the deep-link shape is a regex, not something the DB filter expresses
  // portably).
  const candidates = await prisma.notification.findMany({
    where: { userId: { in: superAdmins.map((u) => u.id) }, link: { not: null } },
    select: { id: true, userId: true, title: true, link: true, createdAt: true },
  });

  const doomed = candidates.filter((n) => isDocumentDeepLink(n.link));

  if (doomed.length === 0) {
    console.log(`Scanned ${candidates.length} super-admin notification(s) with a link — none are document deep links. Clean.`);
    return;
  }

  console.log(`Found ${doomed.length} super-admin document-deep-link notification(s):\n`);
  for (const n of doomed) {
    const u = idToUser.get(n.userId);
    const who = u ? `${u.email}` : n.userId;
    console.log(`  [${new Date(n.createdAt).toISOString().slice(0, 16).replace('T', ' ')}] ${who}  —  "${n.title}"  ${n.link}`);
  }

  if (COMMIT) {
    const r = await prisma.notification.deleteMany({ where: { id: { in: doomed.map((n) => n.id) } } });
    console.log(`\nDone. Deleted ${r.count} notification(s).`);
  } else {
    console.log(`\nDry run complete. Re-run with --commit to delete:  node scripts/cleanup-superadmin-doc-notifications.js --commit`);
  }
}

main()
  .catch((err) => { console.error('Error:', err.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
