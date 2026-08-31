// ─────────────────────────────────────────────────────────────────────────────
// 2FA lockout recovery
//
// Use when Super Admins (incl. Master Admin) are stuck on the "Two-Factor
// Verification" screen and no authenticator is available.
//
// It does two things against the database the app is configured to use
// (DATABASE_URL in the API's environment):
//   1. Turns OFF the "require 2FA at login" policy wherever it's set.
//   2. Clears 2FA on every super_admin account (so none are stuck on the code
//      screen). They can re-enable 2FA later from My Profile.
//
// Run from the odms-api folder:   node scripts/recover-2fa-lockout.mjs
// IMPORTANT: run it against the SAME database the affected site uses. If
// odms-test uses its own DB, run this on that server / with that DATABASE_URL.
// ─────────────────────────────────────────────────────────────────────────────
import prisma from '../src/config/database.js';

const run = async () => {
  // 1) Disable the require-2FA authentication policy everywhere it's set.
  const authSettings = await prisma.orgSetting.findMany({ where: { key: 'authentication' } });
  let disabled = 0;
  for (const s of authSettings) {
    const current = (s.value && typeof s.value === 'object') ? s.value : {};
    if (current.require2fa === false) continue;
    await prisma.orgSetting.update({
      where: { id: s.id },
      data: { value: { ...current, require2fa: false } },
    });
    // Bump the org so any lingering tokens are invalidated cleanly.
    await prisma.organization
      .update({ where: { id: s.orgId }, data: { authPolicyChangedAt: new Date() } })
      .catch(() => {});
    disabled += 1;
    console.log(`  • require2fa OFF for org ${s.orgId}`);
  }
  console.log(`Disabled require-2FA on ${disabled} org setting(s).`);

  // 2) Clear 2FA on every super admin so nobody is stuck on the code screen.
  const supers = await prisma.user.findMany({
    where: { role: { name: 'super_admin' } },
    select: { id: true, email: true, is2faEnabled: true },
  });
  let reset = 0;
  for (const u of supers) {
    await prisma.user.update({
      where: { id: u.id },
      data: { is2faEnabled: false, twofaSecret: null },
    });
    reset += 1;
    console.log(`  • cleared 2FA for super admin ${u.email}`);
  }
  console.log(`Reset 2FA on ${reset} super admin account(s).`);

  console.log('\n✅ Done. Super Admins can now sign in with just email + password.');
  await prisma.$disconnect();
};

run().catch(async (e) => {
  console.error('Recovery failed:', e?.message || e);
  await prisma.$disconnect();
  process.exit(1);
});
