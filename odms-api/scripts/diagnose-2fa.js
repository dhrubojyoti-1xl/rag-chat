/**
 * Diagnose why a user's Authenticator codes are rejected as "Invalid
 * verification code".
 *
 * Usage:
 *   node scripts/diagnose-2fa.js <email>
 *
 * Prints the server clock, the user's 2FA state, and the codes the server
 * would accept right now (current window plus the neighbouring +/-30s and
 * +/-60s windows). Compare the output with what the Authenticator app shows:
 *
 *   - App matches the "current window" code -> clock and secret are both fine.
 *   - App matches a +/-30s or +/-60s code   -> SERVER CLOCK DRIFT.
 *   - App matches none of them              -> SECRET MISMATCH (re-run setup).
 *
 * Read-only: this never writes to the database.
 */

import { PrismaClient } from '@prisma/client';
import speakeasy from 'speakeasy';

const prisma = new PrismaClient();

// Must match verify2FA() in src/services/auth.service.js
const TOTP_STEP = 30;
const SERVER_WINDOW = 1; // server accepts current step +/- this many steps

async function main() {
  const email = process.argv[2];
  if (!email) {
    console.error('Usage: node scripts/diagnose-2fa.js <email>');
    process.exit(1);
  }

  const user = await prisma.user.findFirst({ where: { email } });
  if (!user) {
    console.error(`User with email "${email}" not found.`);
    process.exit(1);
  }

  const nowSec = Math.floor(Date.now() / 1000);

  console.log('--- SERVER CLOCK ---');
  console.log('Server UTC :', new Date().toISOString());
  console.log('Unix time  :', nowSec);
  console.log('(Compare with https://time.is/UTC — a gap over ~30s breaks TOTP.)');
  console.log('');

  console.log('--- USER 2FA STATE ---');
  console.log('Email         :', user.email);
  console.log('2FA enabled   :', user.is2faEnabled);
  console.log('Secret stored :', user.twofaSecret ? 'yes' : 'NO');
  console.log('lastTwofaStep :', user.lastTwofaStep ?? '(none)');
  console.log('');

  if (!user.twofaSecret) {
    console.log('No secret stored — the user never completed setup. Have them scan a fresh QR.');
    return;
  }

  console.log('--- CODES THE SERVER EXPECTS (compare with the Authenticator app) ---');
  for (let d = -2; d <= 2; d++) {
    const code = speakeasy.totp({
      secret: user.twofaSecret,
      encoding: 'base32',
      step: TOTP_STEP,
      time: nowSec + d * TOTP_STEP,
    });
    const offset = d === 0 ? 'current window' : `${d > 0 ? '+' : ''}${d * TOTP_STEP}s`;
    const accepted = Math.abs(d) <= SERVER_WINDOW ? 'ACCEPTED' : 'rejected';
    console.log(`  ${code}   ${offset.padEnd(14)} ${accepted}`);
  }
  console.log('');
  console.log('How to read this:');
  console.log('  App shows the "current window" code  -> clock + secret OK; look elsewhere.');
  console.log('  App shows a +/-30s or +/-60s code    -> SERVER CLOCK DRIFT (sync the clock).');
  console.log('  App shows none of these codes        -> SECRET MISMATCH (reset + rescan QR).');
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
