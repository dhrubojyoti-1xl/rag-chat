/**
 * Add an existing user (by email) to a SECOND company, so you can see the
 * company switcher in action. Creates a Membership only — NOT another User row —
 * so the person keeps one login and simply gains access to another organisation.
 * (A manual stand-in for the Phase 2 "invite existing email to another company" UI.)
 *
 * Usage:
 *   node scripts/add-membership.js --email=you@x.com --org=<orgSlug> [--role="Org Admin"] [--commit]
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const arg = (n) => { const h = process.argv.find((a) => a.startsWith(`--${n}=`)); return h ? h.split('=').slice(1).join('=') : null; };
const COMMIT = process.argv.includes('--commit');

async function main() {
  const email = (arg('email') || '').trim().toLowerCase();
  const orgSlug = (arg('org') || '').trim();
  const roleName = arg('role');
  if (!email || !orgSlug) {
    console.error('Usage: node scripts/add-membership.js --email=you@x.com --org=<orgSlug> [--role="Org Admin"] [--commit]');
    process.exit(1);
  }
  console.log(COMMIT ? '*** COMMIT MODE ***\n' : '--- DRY RUN (no --commit) ---\n');

  const user = await prisma.user.findFirst({ where: { email } });
  if (!user) throw new Error(`No user with email ${email}`);
  const org = await prisma.organization.findUnique({ where: { slug: orgSlug } });
  if (!org) throw new Error(`No organisation with slug "${orgSlug}"`);
  if (org.id === user.orgId) throw new Error(`${email} already has ${org.name} as their home org — pick a DIFFERENT company.`);

  let role = null;
  if (roleName) {
    role = await prisma.role.findFirst({ where: { orgId: org.id, name: roleName } });
    if (!role) throw new Error(`Org "${org.name}" has no role named "${roleName}".`);
  } else {
    role = await prisma.role.findFirst({ where: { orgId: org.id, isDefault: true } })
        || await prisma.role.findFirst({ where: { orgId: org.id } });
    if (!role) throw new Error(`Org "${org.name}" has no roles to assign.`);
  }

  const existing = await prisma.membership.findUnique({ where: { userId_orgId: { userId: user.id, orgId: org.id } } });
  console.log(`user : ${user.email} (${user.firstName} ${user.lastName})`);
  console.log(`org  : ${org.name} (${org.slug})`);
  console.log(`role : ${role.name}`);
  if (existing) { console.log('\nMembership already exists — nothing to do.'); return; }
  console.log(`\n${COMMIT ? 'Creating' : 'Would create'} the membership.`);

  if (COMMIT) {
    await prisma.membership.create({ data: { userId: user.id, orgId: org.id, roleId: role.id, status: 'active', isDefault: false } });
    console.log('\nDone. Log in as this user and the company switcher appears in the header.');
  } else {
    console.log('\nRe-run with --commit to apply.');
  }
}

main().catch((e) => { console.error('Error:', e.message); process.exit(1); }).finally(() => prisma.$disconnect());
