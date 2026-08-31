/**
 * Reset 2FA for a user by email.
 *
 * Usage:
 *   node scripts/reset-2fa.js <email>
 *
 * Example:
 *   node scripts/reset-2fa.js admin@odms.com
 *
 * This will:
 *   - Set is2faEnabled = false
 *   - Clear twofaSecret
 *   - Clear lastTwofaStep (the replay-prevention counter) so the freshly
 *     scanned authenticator starts from a clean slate — a stale counter left
 *     over from a previous secret can otherwise reject the first valid code
 *   - Next login will prompt the user to re-setup 2FA with a new QR code
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const email = process.argv[2];

  if (!email) {
    console.error('Usage: node scripts/reset-2fa.js <email>');
    process.exit(1);
  }

  const user = await prisma.user.findFirst({ where: { email } });

  if (!user) {
    console.error(`User with email "${email}" not found.`);
    process.exit(1);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      is2faEnabled: false,
      twofaSecret: null,
      twofaPendingSecret: null,
      lastTwofaStep: null,
    },
  });

  console.log(`2FA has been reset for ${user.firstName} ${user.lastName} (${email})`);
  console.log('They will be asked to set up 2FA again on next login.');
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
