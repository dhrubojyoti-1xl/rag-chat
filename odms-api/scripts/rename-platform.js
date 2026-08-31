/**
 * One-shot script — rename the stored platform name in the platform-admin
 * org's OrgSetting records.
 *
 * Why: the default in code (utils/systemSettings.js DEFAULTS.platformName) only
 * applies on fresh installs. An already-running platform has the old value
 * persisted in MongoDB, so updating the default in code doesn't change what
 * the System Settings page loads.
 *
 * Usage:
 *   node scripts/rename-platform.js "OldName" "NewName"
 *
 * Default behavior (no args): replaces "ODMS" with "Dizola".
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const OLD_NAME = process.argv[2] || 'ODMS';
const NEW_NAME = process.argv[3] || 'Dizola';

async function main() {
  console.log(`Looking up platform-admin organisation…`);
  const platformOrg = await prisma.organization.findFirst({
    where: { slug: 'platform-admin' },
    select: { id: true, name: true },
  });

  if (!platformOrg) {
    console.error('Platform admin organisation (slug: platform-admin) not found.');
    console.error('Run `npm run prisma:seed` first to initialise the platform.');
    process.exit(1);
  }

  console.log(`Found platform org: ${platformOrg.name} (${platformOrg.id})`);

  const setting = await prisma.orgSetting.findFirst({
    where: { orgId: platformOrg.id, key: 'platform_platformName' },
  });

  if (!setting) {
    console.log('No platform_platformName setting saved yet — the platform is still using the code default.');
    console.log(`Code default is already "${NEW_NAME}" — nothing to do.`);
    return;
  }

  const currentValue = setting.value;
  console.log(`Current stored platform name: "${currentValue}"`);

  if (currentValue === NEW_NAME) {
    console.log(`Already set to "${NEW_NAME}" — nothing to do.`);
    return;
  }

  if (currentValue !== OLD_NAME) {
    console.log(`Stored value is "${currentValue}", not "${OLD_NAME}". Overwriting anyway → "${NEW_NAME}".`);
  }

  await prisma.orgSetting.update({
    where: { id: setting.id },
    data: { value: NEW_NAME },
  });

  console.log(`Updated platform name: "${currentValue}" → "${NEW_NAME}"`);
  console.log('Restart the API server (or wait ~60s for the in-memory cache to expire) for the change to take effect.');
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
