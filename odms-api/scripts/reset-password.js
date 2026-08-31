/**
 * Reset a user's password by email.
 *
 * Hashes with bcryptjs at cost 12 — identical to how the app stores passwords
 * (auth.service.js / user.service.js), so the new password works immediately at
 * login with no further changes.
 *
 * Usage (dry run — shows the user, changes nothing):
 *   node scripts/reset-password.js <email> <newPassword>
 *
 * Apply the change:
 *   node scripts/reset-password.js <email> <newPassword> --commit
 *
 * Example:
 *   node scripts/reset-password.js kunal@jjfindia.com "kunal@jjfindia" --commit
 *
 * Run this against the SAME database the target environment uses. For odms-test
 * / live (separate Atlas DB) run it in that service's Console, not locally.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const [, , emailArg, passwordArg, ...rest] = process.argv;
const COMMIT = rest.includes('--commit');

async function main() {
  if (!emailArg || !passwordArg) {
    console.error('Usage: node scripts/reset-password.js <email> <newPassword> [--commit]');
    process.exit(1);
  }

  const email = emailArg.trim().toLowerCase();
  console.log(COMMIT ? '*** COMMIT MODE ***\n' : '--- DRY RUN (no --commit) ---\n');

  // Match the exact stored email (emails are stored lowercased). Non-unique
  // index on email means there could be more than one row — handle that.
  const users = await prisma.user.findMany({
    where: { email },
    select: { id: true, email: true, firstName: true, lastName: true, orgId: true, status: true },
  });

  if (users.length === 0) {
    console.error(`No user found with email "${email}".`);
    process.exit(1);
  }
  if (users.length > 1) {
    console.log(`WARNING: ${users.length} accounts share this email — all will be updated:\n`);
  }
  for (const u of users) {
    console.log(`  ${u.email}  (id ${u.id}, org ${u.orgId}, status ${u.status})`);
  }

  if (!COMMIT) {
    console.log('\nRe-run with --commit to set the new password.');
    return;
  }

  const hashed = await bcrypt.hash(passwordArg, 12);
  const result = await prisma.user.updateMany({
    where: { email },
    data: { password: hashed },
  });

  console.log(`\nPassword updated for ${result.count} account(s).`);
  console.log(`Login: ${email}  /  ${passwordArg}`);
}

main()
  .catch((e) => { console.error('Error:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
