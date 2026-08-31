import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { DEFAULT_PERMISSIONS } from '../src/utils/constants.js';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // Check if super admin org already exists
  let superOrg = await prisma.organization.findFirst({
    where: { slug: 'platform-admin' },
  });

  if (!superOrg) {
    superOrg = await prisma.organization.create({
      data: {
        name: 'Platform Administration',
        slug: 'platform-admin',
        email: 'admin@odms.com',
        subscriptionPlan: 'enterprise',
        storageLimit: 10737418240, // 10GB
      },
    });
    console.log('Created super admin organization');
  }

  // Check if super admin role exists
  let superRole = await prisma.role.findFirst({
    where: { name: 'super_admin', orgId: superOrg.id },
  });

  if (!superRole) {
    superRole = await prisma.role.create({
      data: {
        orgId: superOrg.id,
        name: 'super_admin',
        permissions: ['*'],
        isSystem: true,
      },
    });
    console.log('Created super admin role');
  }

  // Standard system roles for the platform-admin org, so regular users can be
  // added to it too (previously only super_admin existed here). Idempotent —
  // creates only the roles that are missing.
  const STANDARD_ROLES = ['org_admin', 'hr', 'manager', 'employee'];
  for (const roleName of STANDARD_ROLES) {
    const exists = await prisma.role.findFirst({ where: { name: roleName, orgId: superOrg.id } });
    if (!exists) {
      await prisma.role.create({
        data: {
          orgId: superOrg.id,
          name: roleName,
          permissions: DEFAULT_PERMISSIONS[roleName] || [],
          isSystem: true,
        },
      });
      console.log(`Created ${roleName} role`);
    }
  }

  // Platform support (helpdesk) role — lives in the platform-admin org like
  // super_admin, assigned by a super admin only. Additive: its powers come from
  // the support predicates in rbac.middleware, NOT from these permission strings
  // (which are informational and never grant admin bypass). Idempotent.
  const existingSupport = await prisma.role.findFirst({ where: { name: 'support', orgId: superOrg.id } });
  if (!existingSupport) {
    await prisma.role.create({
      data: {
        orgId: superOrg.id,
        name: 'support',
        permissions: ['support:read', 'support:reply', 'support:impersonate', 'users:read'],
        isSystem: true,
      },
    });
    console.log('Created support role');
  }

  // Check if super admin user exists
  const existingAdmin = await prisma.user.findFirst({
    where: { email: 'admin@odms.com', orgId: superOrg.id },
  });

  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash('Admin@123', 12);
    await prisma.user.create({
      data: {
        orgId: superOrg.id,
        email: 'admin@odms.com',
        password: hashedPassword,
        firstName: 'Super',
        lastName: 'Admin',
        roleId: superRole.id,
        status: 'active',
        is2faEnabled: false,
      },
    });
    console.log('Created super admin user');
  }

  console.log('');
  console.log('Seed completed!');
  console.log('Super Admin: admin@odms.com / Admin@123');
  console.log('Org Slug: platform-admin');
}

main()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
