/**
 * Delete the stray duplicate accounts flagged by find-duplicate-emails.js so the
 * unique index `users_email_key` can be built by `prisma db push`.
 *
 * Usage:
 *   node scripts/delete-duplicate-emails.js          # dry run — shows what it WOULD do
 *   node scripts/delete-duplicate-emails.js --commit  # actually delete
 *
 * SAFETY:
 *   - Deletes ONLY the explicit ids listed in DELETE_IDS below. It never guesses.
 *     These are the "no related records" / no-login strays from the report; the
 *     account holding the real data (documents, audit logs) is kept.
 *   - Before deleting a user it removes that user's own child records (notifications,
 *     audit logs, etc.) so the delete cannot fail on a dangling relation.
 *   - It refuses to delete the LAST remaining account for an email — you can never
 *     wipe an address entirely by accident.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const COMMIT = process.argv.includes('--commit');

// Exact stray ids to remove (from find-duplicate-emails.js). Keepers are NOT listed.
const DELETE_IDS = [
  '6a4e46f4570da15673a82301', // poonam.oriontech+1 — gtgt ffgf (nanobot-pvt, no records)
  '6a4f649f570da15673a82557', // poonam.oriontech+1 — Rima Rahatane (orion-industries, 1 notif)
  '6a4e0ac1570da15673a8218d', // hitesh.oriontech+25 — Suresh Mehta (apple, 1 notif)
  '6a55c737570da15673a83314', // subodh.oriontech+10 — Subodh Gavhane (dfg, inactive, no records)
];

// Collections that reference a user; wiped for a doomed account before it is deleted.
// Each entry: [prisma delegate, where-clause builder]. Missing fields are harmless.
const CHILD_SWEEP = (uid) => ([
  ['notification',       { userId: uid }],
  ['auditLog',           { userId: uid }],
  ['comment',            { userId: uid }],
  ['userSignature',      { userId: uid }],
  ['sharedLink',         { userId: uid }],
  ['visitorLog',         { userId: uid }],
  ['visitorSession',     { userId: uid }],
]);

async function main() {
  console.log(COMMIT ? '*** COMMIT MODE — changes WILL be written ***\n'
                     : '--- DRY RUN (no --commit) — nothing will be deleted ---\n');

  const targets = await prisma.user.findMany({
    where: { id: { in: DELETE_IDS } },
    select: { id: true, email: true, firstName: true, lastName: true },
  });

  const foundIds = new Set(targets.map((t) => t.id));
  for (const id of DELETE_IDS) {
    if (!foundIds.has(id)) console.log(`note: id ${id} not found (already deleted?) — skipping`);
  }
  if (targets.length === 0) {
    console.log('\nNothing to delete. Run `npx prisma db push` again.');
    return;
  }

  // Guard: never leave an email with zero accounts.
  for (const t of targets) {
    const total = await prisma.user.count({ where: { email: t.email } });
    const deletingForEmail = targets.filter((x) => x.email === t.email).length;
    if (deletingForEmail >= total) {
      throw new Error(
        `Refusing to run: this would delete ALL ${total} account(s) for ${t.email}. ` +
        'Check DELETE_IDS — a keeper must remain.',
      );
    }
  }

  for (const t of targets) {
    console.log(`${COMMIT ? 'DELETING' : 'would delete'}: ${t.email}  —  ${t.firstName} ${t.lastName}  (${t.id})`);

    if (COMMIT) {
      for (const [model, where] of CHILD_SWEEP(t.id)) {
        try {
          const r = await prisma[model].deleteMany({ where });
          if (r.count) console.log(`    cleared ${r.count} ${model}(s)`);
        } catch (e) {
          console.log(`    (skip ${model}: ${e.message.split('\n')[0]})`);
        }
      }
      await prisma.user.delete({ where: { id: t.id } });
      console.log('    user deleted');
    }
  }

  console.log(`\n${COMMIT ? 'Done.' : 'Dry run complete.'} ${targets.length} account(s) ${COMMIT ? 'removed' : 'would be removed'}.`);
  console.log(COMMIT
    ? '\nNow run:  npx prisma db push   (builds users_email_key)'
    : '\nRe-run with --commit to apply:  node scripts/delete-duplicate-emails.js --commit');
}

main()
  .catch((err) => { console.error('Error:', err.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
