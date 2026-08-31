/**
 * Create-or-reset a user, so "can't login" is fixed whether the account is
 * missing OR just has the wrong password.
 *
 *   - User exists  -> resets their password (bcryptjs, cost 12).
 *   - User missing -> creates it under the given organisation, with a role and a
 *     "home" membership (so it also works with the company switcher).
 *
 * Always prints the DB host it is connected to, so you can be sure you're on the
 * right database BEFORE committing.
 *
 * Usage:
 *   # 1. Discover organisations (find the right slug):
 *   node scripts/provision-user.js
 *
 *   # 2. Dry run (shows what it will do, changes nothing):
 *   node scripts/provision-user.js <email> <password> <orgSlug>
 *
 *   # 3. Apply:
 *   node scripts/provision-user.js <email> <password> <orgSlug> --commit
 *
 * Example:
 *   node scripts/provision-user.js kunal@jjfindia.com "kunal@jjfindia" jjf-india --commit
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const [, , emailArg, passwordArg, orgSlugArg, ...rest] = process.argv;
const COMMIT = rest.includes('--commit');

const dbHost = (process.env.DATABASE_URL || 'unset')
  .replace(/\/\/[^@]*@/, '//***@')
  .replace(/\?.*/, '');

async function listOrgs() {
  const orgs = await prisma.organization.findMany({
    select: { slug: true, name: true, email: true },
    orderBy: { name: 'asc' },
  });
  console.log(`\nOrganisations on this database (${orgs.length}):\n`);
  for (const o of orgs) console.log(`  slug: ${o.slug}\t name: ${o.name}\t email: ${o.email}`);
  console.log('\nRe-run with:  node scripts/provision-user.js <email> <password> <slug> [--commit]');
}

async function main() {
  console.log(`DB host: ${dbHost}`);
  console.log(COMMIT ? '*** COMMIT MODE ***' : '--- DRY RUN (no --commit) ---');

  // No args -> discovery mode: just list organisations.
  if (!emailArg || !passwordArg || !orgSlugArg) {
    await listOrgs();
    return;
  }

  const email = emailArg.trim().toLowerCase();

  // If the user already exists anywhere, this is a password RESET.
  const existing = await prisma.user.findFirst({ where: { email } });
  if (existing) {
    console.log(`\nUser already exists (id ${existing.id}, org ${existing.orgId}). This will RESET the password.`);
    if (!COMMIT) { console.log('\nRe-run with --commit to apply.'); return; }
    const hashed = await bcrypt.hash(passwordArg, 12);
    await prisma.user.update({ where: { id: existing.id }, data: { password: hashed } });
    console.log(`\nPassword reset. Login: ${email} / ${passwordArg}`);
    return;
  }

  // Otherwise CREATE it under the given organisation.
  const org = await prisma.organization.findFirst({ where: { slug: orgSlugArg.trim() } });
  if (!org) {
    console.log(`\nNo organisation with slug "${orgSlugArg}". Pick one of these:`);
    await listOrgs();
    return;
  }

  // Prefer the org_admin role; fall back to any role in that org.
  const role =
    (await prisma.role.findFirst({ where: { orgId: org.id, name: 'org_admin' } })) ||
    (await prisma.role.findFirst({ where: { orgId: org.id } }));
  if (!role) {
    console.log(`\nOrganisation "${org.name}" has no roles — cannot create a user. Check the org.`);
    return;
  }

  const firstName = (email.split('@')[0].split('+')[0]) || 'User';
  console.log(`\nWill CREATE user "${email}" in org "${org.name}" (${org.slug}) as role "${role.name}".`);
  if (!COMMIT) { console.log('\nRe-run with --commit to create.'); return; }

  const hashed = await bcrypt.hash(passwordArg, 12);
  const user = await prisma.user.create({
    data: {
      orgId: org.id,
      email,
      password: hashed,
      firstName,
      lastName: '',
      roleId: role.id,
      status: 'active',
    },
  });

  // Home membership so the account also works with the company switcher.
  await prisma.membership.create({
    data: { userId: user.id, orgId: org.id, roleId: role.id, status: 'active', isDefault: true },
  });

  console.log(`\nCreated. Login: ${email} / ${passwordArg}`);
}

main()
  .catch((e) => { console.error('Error:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
