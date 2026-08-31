/**
 * Resolve the one duplicate category ("finance" in Global Innovations Limited)
 * by RENAMING the second row so its (name, orgId) is unique. Nothing is deleted —
 * the document it owns and both child categories are untouched.
 *
 * Usage:
 *   node scripts/rename-duplicate-category.js            # dry run
 *   node scripts/rename-duplicate-category.js --commit    # apply
 *
 * After this, `npx prisma db push` can build categories_name_orgId_key.
 * You can rename "Finance 2" to anything you prefer later in the app UI.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const COMMIT = process.argv.includes('--commit');

const ID = '6a30df83431fbbbb06300e03'; // the "finance" row that owns documents=1
const NEW_NAME = 'Finance 2';

async function main() {
  console.log(COMMIT ? '*** COMMIT MODE ***\n' : '--- DRY RUN (no --commit) ---\n');

  const cat = await prisma.category.findUnique({
    where: { id: ID },
    select: { id: true, name: true, orgId: true },
  });
  if (!cat) throw new Error(`Category ${ID} not found (already renamed?).`);

  // Never rename into another existing name in the same org.
  const clash = await prisma.category.findFirst({
    where: { orgId: cat.orgId, name: NEW_NAME },
  });
  if (clash) throw new Error(`"${NEW_NAME}" already exists in this org — choose a different NEW_NAME.`);

  console.log(`${COMMIT ? 'Renaming' : 'Would rename'} category ${ID}: "${cat.name}" -> "${NEW_NAME}"`);

  if (COMMIT) {
    await prisma.category.update({ where: { id: ID }, data: { name: NEW_NAME } });
    console.log('Done. Now run:  npx prisma db push');
  } else {
    console.log('\nRe-run with --commit to apply.');
  }
}

main()
  .catch((err) => { console.error('Error:', err.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
