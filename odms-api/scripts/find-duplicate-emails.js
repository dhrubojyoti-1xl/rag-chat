/**
 * Report users that share an email address.
 *
 * Usage:
 *   node scripts/find-duplicate-emails.js
 *
 * READ-ONLY. This never writes or deletes anything — it prints what it finds so
 * a human can decide which row survives.
 *
 * Why this matters:
 *   schema.prisma declares `@@unique([email])`, but that index was never built
 *   on every database (prisma db push fails with E11000 while duplicates exist).
 *   Meanwhile auth.service.login() resolves an account with
 *   `findFirst({ where: { email } })` using a CASE-INSENSITIVE match — so when
 *   two rows share an address, the session goes to whichever row the database
 *   happens to return first. Google SSO would key off the same email, making it
 *   worse.
 *
 * Two distinct problems are reported:
 *   - EXACT duplicates: identical email strings. These block the unique index.
 *   - CASE VARIANTS: same address, different case (Bob@x.com / bob@x.com).
 *     A unique index on `email` would NOT catch these, but login's
 *     case-insensitive lookup still treats them as one account.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Relations that indicate a row is a real, in-use account rather than a stray.
const COUNTS = {
  documents: true,
  comments: true,
  auditLogs: true,
  folders: true,
  signatures: true,
  signatureRequestsSent: true,
  signatureRequestsReceived: true,
  supportTicketsCreated: true,
  notifications: true,
};

const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : '—');

async function main() {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      status: true,
      is2faEnabled: true,
      createdAt: true,
      lastLogin: true,
      organization: { select: { name: true, slug: true } },
      role: { select: { name: true } },
      _count: { select: COUNTS },
    },
    orderBy: { createdAt: 'asc' },
  });

  // Group case-insensitively — that mirrors how login actually resolves a user.
  const groups = new Map();
  for (const u of users) {
    const key = (u.email || '').trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(u);
  }

  const dupes = [...groups.entries()].filter(([, rows]) => rows.length > 1);

  console.log(`Scanned ${users.length} users.`);
  if (dupes.length === 0) {
    console.log('\nNo duplicate emails. `npx prisma db push` should build users_email_key cleanly.');
    return;
  }

  console.log(`Found ${dupes.length} email(s) used by more than one account.\n`);

  for (const [key, rows] of dupes) {
    const exact = new Set(rows.map((r) => r.email));
    const kind = exact.size === 1 ? 'EXACT DUPLICATE (blocks the unique index)'
                                  : 'CASE VARIANTS (unique index will NOT catch this)';
    console.log('='.repeat(78));
    console.log(`${key}   —   ${rows.length} accounts   —   ${kind}`);
    console.log('='.repeat(78));

    // Suggest a keeper: most related data wins, then most recent login.
    const score = (r) => Object.values(r._count).reduce((a, b) => a + b, 0);
    const ranked = [...rows].sort(
      (a, b) => score(b) - score(a) ||
        new Date(b.lastLogin || 0) - new Date(a.lastLogin || 0),
    );

    for (const r of rows) {
      const data = Object.entries(r._count).filter(([, n]) => n > 0)
        .map(([k, n]) => `${k}=${n}`).join(', ') || 'no related records';
      const suggest = r.id === ranked[0].id ? '  <-- most data / most recent login' : '';
      console.log(`
  id         : ${r.id}${suggest}
  email      : "${r.email}"
  name       : ${r.firstName} ${r.lastName}
  org        : ${r.organization?.name || '?'} (${r.organization?.slug || '?'})
  role       : ${r.role?.name || '—'}
  status     : ${r.status}    2FA: ${r.is2faEnabled ? 'on' : 'off'}
  created    : ${fmt(r.createdAt)}    last login: ${fmt(r.lastLogin)}
  owns       : ${data}`);
    }
    console.log('');
  }

  console.log('='.repeat(78));
  console.log(`
Nothing was changed — this is a read-only report.

How to read it:
  - A row with "no related records", status inactive, and no last login is
    almost always a stray test account and safe to remove.
  - A row that owns documents/signatures/audit logs is a real account. Deleting
    it orphans that data — reassign or keep that row instead.

Once each address maps to exactly ONE account:
  npx prisma db push        # builds users_email_key so this cannot recur

Note: a unique index on "email" is case-SENSITIVE, so it will not stop
Bob@x.com and bob@x.com coexisting. If CASE VARIANTS were reported above,
normalise those addresses to lowercase too — login matches case-insensitively
and would otherwise still be ambiguous.
`);
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
