import prisma from '../config/database.js';

const DEFAULT_PLANS = [
  {
    key: 'free',
    name: 'Free',
    description: 'Perfect for individuals or small teams getting started.',
    monthlyPriceINR: 0,
    yearlyPriceINR: 0,
    monthlyPriceUSD: 0,
    yearlyPriceUSD: 0,
    features: ['Up to 5 Users', '10 GB Storage', 'Basic Document Management', 'Folder Organisation', 'Email Notifications', 'Email Support'],
    maxUsers: 5,
    maxStorageGB: 10,
    isActive: true,
    isPopular: false,
    ctaLabel: 'Get Started Free',
    sortOrder: 0,
  },
  {
    key: 'starter',
    name: 'Starter',
    description: 'For growing teams that need more power and collaboration.',
    monthlyPriceINR: 999,
    yearlyPriceINR: 799,
    monthlyPriceUSD: 12,
    yearlyPriceUSD: 10,
    features: ['Up to 25 Users', '50 GB Storage', 'E-Signatures', 'Expiry & Renewal Tracking', 'Role-Based Access', 'Priority Support'],
    maxUsers: 25,
    maxStorageGB: 50,
    isActive: true,
    isPopular: false,
    ctaLabel: 'Start Free Trial',
    sortOrder: 1,
  },
  {
    key: 'professional',
    name: 'Professional',
    description: 'For organisations that need full control and compliance.',
    monthlyPriceINR: 2999,
    yearlyPriceINR: 2399,
    monthlyPriceUSD: 35,
    yearlyPriceUSD: 28,
    features: ['Up to 100 Users', '200 GB Storage', 'Everything in Starter', 'Advanced Roles & Permissions', 'Audit Logs', '2FA Security', 'Document Watermarking', 'Dedicated Account Manager'],
    maxUsers: 100,
    maxStorageGB: 200,
    isActive: true,
    isPopular: true,
    ctaLabel: 'Start Free Trial',
    sortOrder: 2,
  },
  {
    key: 'enterprise',
    name: 'Enterprise',
    description: 'Custom solutions for large organisations with unique needs.',
    monthlyPriceINR: 0,
    yearlyPriceINR: 0,
    monthlyPriceUSD: 0,
    yearlyPriceUSD: 0,
    features: ['Unlimited Users', 'Unlimited Storage', 'Everything in Professional', 'SSO Integration', 'Custom Integrations (API)', 'SLA Agreement', 'On-Premise Option', '24/7 Dedicated Support'],
    maxUsers: null,
    maxStorageGB: null,
    isActive: true,
    isPopular: false,
    ctaLabel: 'Contact Sales',
    sortOrder: 3,
  },
];

async function seedPlans() {
  console.log('Seeding plans...');
  for (const plan of DEFAULT_PLANS) {
    await prisma.plan.upsert({
      where: { key: plan.key },
      update: plan,
      create: plan,
    });
    console.log(`✅ ${plan.name} plan seeded`);
  }
  console.log('Plans seeded successfully!');
  await prisma.$disconnect();
}

seedPlans().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
