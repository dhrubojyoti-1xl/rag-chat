/**
 * Backfill the new policy-authoring permissions — `policies:create` and
 * `policies:submit` — onto existing roles so HR (and org_admin, for data
 * consistency) can author policies and submit them for approval.
 *
 * These let a non-admin (e.g. HR) create a policy and submit it to an Org Admin
 * for approval. Approve/Publish/Reject stay Org-Admin-only. DEFAULT_PERMISSIONS
 * only applies when a NEW org is seeded, so roles that already exist won't get
 * these until an Org Admin toggles them in Role Management or this script runs.
 *
 * Usage:
 *   node scripts/backfill-policy-author-permissions.js           # dry run
 *   node scripts/backfill-policy-author-permissions.js --commit  # apply
 *
 * SAFETY:
 *   - Only ADDS the two permissions to roles named in TARGET_ROLES that don't
 *     already have them. Never removes anything, never touches custom roles.
 *   - org_admin/super_admin auto-pass permission checks; org_admin is included
 *     only to match DEFAULT_PERMISSIONS.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const COMMIT = process.argv.includes('--commit');
const PERMISSIONS = ['policies:create', 'policies:submit'];
// Roles that DEFAULT_PERMISSIONS grants the authoring permissions to.
const TARGET_ROLES = ['org_admin', 'hr'];

async function main() {
  console.log(COMMIT ? '*** COMMIT MODE — roles WILL be updated ***\n'
                     : '--- DRY RUN (no --commit) — nothing will be written ---\n');

  const roles = await prisma.role.findMany({
    where: { name: { in: TARGET_ROLES } },
    select: { id: true, name: true, orgId: true, permissions: true },
  });

  let toUpdate = 0;
  for (const role of roles) {
    const perms = Array.isArray(role.permissions) ? role.permissions : [];
    const missing = PERMISSIONS.filter((p) => !perms.includes(p));
    if (missing.length === 0) continue;

    toUpdate++;
    console.log(`${COMMIT ? 'UPDATING' : 'would update'}: role "${role.name}" (org ${role.orgId}) — add ${missing.join(', ')}`);

    if (COMMIT) {
      await prisma.role.update({
        where: { id: role.id },
        data: { permissions: [...perms, ...missing] },
      });
    }
  }

  if (toUpdate === 0) {
    console.log('All target roles already have the authoring permissions. Nothing to do.');
  } else {
    console.log(`\n${COMMIT ? 'Done.' : 'Dry run complete.'} ${toUpdate} role(s) ${COMMIT ? 'updated' : 'would be updated'}.`);
    if (!COMMIT) console.log('Re-run with --commit to apply:  node scripts/backfill-policy-author-permissions.js --commit');
  }
}

main()
  .catch((err) => { console.error('Error:', err.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
