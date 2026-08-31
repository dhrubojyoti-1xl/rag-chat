import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  try {
    const users = await prisma.user.findMany({
      include: { role: true, organization: true },
    });

    if (users.length === 0) {
      console.log('No users found in database. You need to run: npm run prisma:seed');
    } else {
      console.log('Users in database:');
      users.forEach(u => {
        console.log(`  Email: ${u.email} | Org: ${u.organization?.slug} | Role: ${u.role?.name} | Status: ${u.status}`);
      });
    }

    const orgs = await prisma.organization.findMany();
    console.log('\nOrganizations:');
    orgs.forEach(o => {
      console.log(`  Name: ${o.name} | Slug: ${o.slug} | Active: ${o.isActive}`);
    });
  } catch (error) {
    console.error('Error:', error.message);
  } finally {
    await prisma.$disconnect();
  }
}

main();
