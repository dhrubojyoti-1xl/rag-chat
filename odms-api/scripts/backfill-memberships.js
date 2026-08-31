/**
 * Backfill one Membership per existing user so the company switcher has data.
 * Every user gets a single membership mirroring their current org/role/dept,
 * flagged isDefault (their home org). Idempotent (skips existing).
 *
 * Usage:
 *   node scripts/backfill-memberships.js            # dry run
 *   node scripts/backfill-memberships.js --commit    # create the rows
 *
 * Run AFTER `prisma db push` has created the memberships collection.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const COMMIT = process.argv.includes('--commit');

async function main() {
  console.log(COMMIT ? '*** COMMIT MODE ***\n' : '--- DRY RUN (no --commit) ---\n');
  const users = await prisma.user.findMany({
    select: { id: true, email: true, orgId: true, roleId: true, departmentId: true, status: true },
  });

  let created = 0;
  let already = 0;
  for (const u of users) {
    const exists = await prisma.membership.findUnique({
      where: { userId_orgId: { userId: u.id, orgId: u.orgId } },
    });
    if (exists) { already += 1; continue; }
    console.log(`${COMMIT ? 'creating' : 'would create'} membership: ${u.email} → org ${u.orgId}`);
    if (COMMIT) {
      await prisma.membership.create({
        data: {
          userId: u.id, orgId: u.orgId, roleId: u.roleId, departmentId: u.departmentId,
          status: u.status === 'active' ? 'active' : 'inactive', isDefault: true,
        },
      });
    }
    created += 1;
  }
  console.log(`\nScanned ${users.length} users. ${already} already had a membership.`);
  console.log(`${COMMIT ? 'Created' : 'Would create'} ${created} membership(s).`);
  if (!COMMIT) console.log('\nRe-run with --commit to apply.');
}

main().catch((e) => { console.error('Error:', e.message); process.exit(1); }).finally(() => prisma.$disconnect());
