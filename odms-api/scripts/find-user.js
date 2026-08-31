/**
 * Find user accounts by a fragment of their email or name.
 *
 * Usage:
 *   node scripts/find-user.js kunal
 *   node scripts/find-user.js jjf
 *   node scripts/find-user.js jjfindia
 *
 * Prints every matching account with its EXACT stored email, org and status,
 * so you can see how the address is really spelled before resetting a password.
 * Emails are stored lowercased; the search is case-insensitive on the fragment.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const term = (process.argv[2] || '').trim().toLowerCase();

async function main() {
  if (!term) {
    console.error('Usage: node scripts/find-user.js <fragment>   (e.g. kunal)');
    process.exit(1);
  }

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { contains: term } },
        { firstName: { contains: term } },
        { lastName: { contains: term } },
      ],
    },
    select: {
      email: true, firstName: true, lastName: true,
      orgId: true, status: true, is2faEnabled: true,
    },
  });

  if (users.length === 0) {
    console.log(`No accounts match "${term}".`);
    console.log('Try a shorter/different fragment (e.g. the company domain, or the first name).');
    return;
  }

  console.log(`Found ${users.length} account(s) matching "${term}":\n`);
  for (const u of users) {
    const name = [u.firstName, u.lastName].filter(Boolean).join(' ') || '(no name)';
    console.log(`  email: ${u.email}`);
    console.log(`   name: ${name}   status: ${u.status}   2FA: ${u.is2faEnabled ? 'ON' : 'off'}   org: ${u.orgId}\n`);
  }
}

main()
  .catch((e) => { console.error('Error:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
