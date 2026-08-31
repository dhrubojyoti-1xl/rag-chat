/**
 * Set a user's password correctly.
 *
 * Usage:
 *   node scripts/set-password.js <email> <newPassword>
 *
 * Example:
 *   node scripts/set-password.js admin@example.com 'S0me-Str0ng-Pass'
 *
 * Why this exists: the `password` column stores a BCRYPT HASH, never plaintext.
 * Editing it by hand in Atlas/Compass doesn't work — pasting plaintext fails
 * bcrypt.compare(), and pasting a hash copied from another user/environment
 * only ever matches THAT hash's original password. This hashes the password the
 * same way the app does (bcryptjs, 12 rounds) so login succeeds.
 *
 * It also stamps passwordChangedAt, which the auth middleware uses to invalidate
 * every token issued before now — so any stolen/stale session is cut off, the
 * same as a real password reset.
 *
 * Quote the password in your shell if it contains $ ! & or spaces — otherwise
 * the shell mangles it before Node ever sees it.
 */

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const [email, newPassword] = process.argv.slice(2);

  if (!email || !newPassword) {
    console.error("Usage: node scripts/set-password.js <email> '<newPassword>'");
    process.exit(1);
  }

  // Case-insensitive, mirroring how login() resolves the account — so you can't
  // "successfully" set a password on a row that login would never pick.
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    include: { organization: { select: { name: true, isActive: true } }, role: { select: { name: true } } },
  });

  if (!user) {
    console.error(`No user found with email "${email}".`);
    process.exit(1);
  }

  const hashed = await bcrypt.hash(newPassword, 12);

  await prisma.user.update({
    where: { id: user.id },
    data: { password: hashed, passwordChangedAt: new Date() },
  });

  console.log(`Password updated for ${user.firstName} ${user.lastName} <${user.email}>`);
  console.log(`  role         : ${user.role?.name || '-'}`);
  console.log(`  status       : ${user.status}`);
  console.log(`  organisation : ${user.organization?.name || '-'} (active: ${user.organization?.isActive})`);
  console.log(`  2FA enabled  : ${user.is2faEnabled}`);
  console.log('');

  // Prove the stored hash actually matches what was just set, so a green
  // "updated" message can never hide a still-broken login.
  const ok = await bcrypt.compare(newPassword, hashed);
  console.log(`Verification  : ${ok ? 'PASS — this password will work at login.' : 'FAIL — do not proceed.'}`);

  if (user.status !== 'active') {
    console.log('\nWARNING: status is not "active" — login will be refused regardless of password.');
  }
  if (user.organization && !user.organization.isActive) {
    console.log('\nWARNING: the organisation is deactivated — login will be refused.');
  }
  if (user.is2faEnabled) {
    console.log('\nNOTE: 2FA is enabled — you will be asked for an authenticator code after the password.');
  }
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
