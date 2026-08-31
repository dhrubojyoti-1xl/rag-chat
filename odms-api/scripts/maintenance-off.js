/**
 * One-shot script — turn OFF maintenance mode by setting the
 * platform_maintenanceMode OrgSetting record's value to false.
 *
 * Use this if you toggled maintenance mode ON in the UI and now can't (or
 * don't want to) reach the System Settings page to flip it back.
 *
 * Usage:
 *   node scripts/maintenance-off.js
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Looking up platform-admin organisation…');
  const platformOrg = await prisma.organization.findFirst({
    where: { slug: 'platform-admin' },
    select: { id: true, name: true },
  });

  if (!platformOrg) {
    console.error('Platform admin organisation (slug: platform-admin) not found.');
    process.exit(1);
  }

  const setting = await prisma.orgSetting.findFirst({
    where: { orgId: platformOrg.id, key: 'platform_maintenanceMode' },
  });

  if (!setting) {
    console.log('No platform_maintenanceMode setting saved — code default (false) is in effect already.');
    return;
  }

  if (setting.value === false) {
    console.log('Maintenance mode is already OFF — nothing to do.');
    return;
  }

  await prisma.orgSetting.update({
    where: { id: setting.id },
    data: { value: false },
  });

  console.log('✅ Maintenance mode turned OFF.');
  console.log('Restart the API server (or wait ~60s for the cache to expire) for the change to take effect platform-wide.');
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
