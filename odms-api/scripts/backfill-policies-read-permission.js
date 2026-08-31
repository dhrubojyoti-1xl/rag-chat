/**
 * Backfill the new `policies:read` + `policies:download` permissions onto
 * existing roles so employees/hr/managers keep access to the company Policy
 * Documents module after it became permission-gated (bug 0017119 follow-up).
 *
 * DEFAULT_PERMISSIONS only applies when a NEW org is seeded, so roles that
 * already exist in the DB won't have `policies:read` until an Org Admin toggles
 * it or this script runs.
 *
 * Usage:
 *   node scripts/backfill-policies-read-permission.js           # dry run — shows what it WOULD change
 *   node scripts/backfill-policies-read-permission.js --commit  # actually update
 *
 * SAFETY:
 *   - Only adds `policies:read` to roles whose name is one of TARGET_ROLES and
 *     that don't already have it. Never removes anything, never touches other
 *     permissions, never touches custom roles (Org Admin grants those manually).
 *   - super_admin / org_admin auto-pass permission checks, so they don't need it,
 *     but org_admin is included for data consistency with DEFAULT_PERMISSIONS.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const COMMIT = process.argv.includes('--commit');
const PERMISSIONS = ['policies:read', 'policies:view', 'policies:download'];
// Match the roles that DEFAULT_PERMISSIONS grants the policy permissions.
const TARGET_ROLES = ['org_admin', 'hr', 'manager', 'employee'];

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
    if (missing.length === 0) continue; // already has both — skip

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
    console.log('All target roles already have policies:read. Nothing to do.');
  } else {
    console.log(`\n${COMMIT ? 'Done.' : 'Dry run complete.'} ${toUpdate} role(s) ${COMMIT ? 'updated' : 'would be updated'}.`);
    if (!COMMIT) console.log('Re-run with --commit to apply:  node scripts/backfill-policies-read-permission.js --commit');
  }
}

main()
  .catch((err) => { console.error('Error:', err.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
