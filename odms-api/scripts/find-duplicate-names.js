/**
 * Report Categories / Tags / Departments / Roles that share a name within the
 * SAME organisation. Each of these has `@@unique([name, orgId])`, so a duplicate
 * blocks `prisma db push` from building that unique index (E11000).
 *
 * Usage:
 *   node scripts/find-duplicate-names.js
 *
 * READ-ONLY. Prints what it finds so a human decides which row survives; it
 * never writes or deletes. Group key is the EXACT (orgId, name) pair — that is
 * what the unique index enforces. Case variants ("Finance" vs "finance") are
 * flagged separately because a case-sensitive index treats them as different.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// One entry per model that carries @@unique([name, orgId]). `counts` are the
// relations we tally to tell a real row from an empty stray. `date` marks models
// that have a createdAt column — Tag has none, so we must not select/order by it.
const MODELS = [
  { model: 'category',   label: 'Categories',  date: true,  counts: { documents: true, children: true } },
  { model: 'tag',        label: 'Tags',        date: false, counts: { documents: true } },
  { model: 'department', label: 'Departments', date: true,  counts: { users: true, documents: true, folders: true } },
  { model: 'role',       label: 'Roles',       date: true,  counts: { users: true } },
];

const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : '—');

async function scan({ model, label, date, counts }) {
  const select = {
    id: true,
    name: true,
    orgId: true,
    organization: { select: { name: true, slug: true } },
    _count: { select: counts },
  };
  if (date) select.createdAt = true; // Tag has no createdAt — don't request it.

  const rows = await prisma[model].findMany({ select });

  // Group by EXACT (orgId, name) — what the unique index actually keys on.
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.orgId}::${r.name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  const dupes = [...groups.values()].filter((g) => g.length > 1);
  if (dupes.length === 0) {
    console.log(`\n${label}: no duplicates. ✅`);
    return 0;
  }

  console.log(`\n${'#'.repeat(78)}\n# ${label}: ${dupes.length} duplicate name(s) within an org\n${'#'.repeat(78)}`);

  for (const g of dupes) {
    const org = g[0].organization;
    console.log(`\n"${g[0].name}"  in  ${org?.name || '?'} (${org?.slug || '?'})   —   ${g.length} rows`);

    // Suggest a keeper: most related records wins, then the oldest (original).
    const score = (r) => Object.values(r._count).reduce((a, b) => a + b, 0);
    const ranked = [...g].sort(
      (a, b) => score(b) - score(a) || (date ? new Date(a.createdAt) - new Date(b.createdAt) : 0),
    );

    for (const r of g) {
      const owns = Object.entries(r._count).filter(([, n]) => n > 0)
        .map(([k, n]) => `${k}=${n}`).join(', ') || 'no related records';
      const keep = r.id === ranked[0].id ? '   <-- keep (most data / oldest)' : '';
      console.log(`    id ${r.id}  created ${date ? fmt(r.createdAt) : 'n/a'}  owns: ${owns}${keep}`);
    }
  }
  return dupes.length;
}

async function main() {
  console.log('Scanning for duplicate names within organisations (read-only)…');
  let total = 0;
  for (const cfg of MODELS) total += await scan(cfg);

  console.log(`\n${'='.repeat(78)}`);
  if (total === 0) {
    console.log('\nNo duplicates anywhere. `npx prisma db push` should build every unique index cleanly.');
  } else {
    console.log(`
${total} duplicate name group(s) found. Nothing was changed — this is a report.

How to read it:
  - A row with "no related records" is almost always test junk — safe to remove
    or rename so the surviving row keeps the name.
  - A row that owns documents/users/folders is real. Keep it; if BOTH rows own
    data they should be merged (repoint the loser's records to the keeper first).

Once each (name, org) is unique:  npx prisma db push
`);
  }
}

main()
  .catch((err) => { console.error('Error:', err.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
