import prisma from '../config/database.js';
import planService from './plan.service.js';

// Country-wise packaging: per-country PRICE + CURRENCY overrides on top of the
// global plans. Features/limits never change by country — they always come from
// the base Plan definitions. If a country has no package, the default (USD)
// package is used so a valid plan is always shown.
//
// Base Plan price fields: monthlyPriceUSD / yearlyPriceUSD / monthlyPriceINR /
// yearlyPriceINR. A CountryPackage stores `prices` keyed by plan key:
//   { "free": { monthly, yearly }, "starter": { monthly, yearly }, ... }
class CountryPackageService {
  async getAll() {
    return prisma.countryPackage.findMany({
      orderBy: [{ isDefault: 'desc' }, { countryName: 'asc' }],
    });
  }

  async findByCode(code) {
    if (!code) return null;
    return prisma.countryPackage.findUnique({ where: { countryCode: code.toUpperCase() } });
  }

  async getDefault() {
    return prisma.countryPackage.findFirst({ where: { isDefault: true } });
  }

  async upsert(data = {}) {
    const code = String(data.countryCode || '').trim().toUpperCase();
    if (!/^[A-Z]{2,8}$/.test(code)) throw new Error('A valid country code is required');

    if (data.isDefault) {
      await prisma.countryPackage.updateMany({
        where: { isDefault: true, NOT: { countryCode: code } },
        data: { isDefault: false },
      });
    }

    const payload = {
      countryName: data.countryName || code,
      currency: (data.currency || 'USD').toUpperCase(),
      isDefault: !!data.isDefault,
      isActive: data.isActive ?? true,
      prices: data.prices || {},
    };

    const existing = await this.findByCode(code);
    if (existing) {
      return prisma.countryPackage.update({ where: { countryCode: code }, data: payload });
    }
    return prisma.countryPackage.create({ data: { countryCode: code, ...payload } });
  }

  async remove(code) {
    const pkg = await this.findByCode(code);
    if (!pkg) return;
    if (pkg.isDefault) throw new Error('The default package cannot be deleted');
    await prisma.countryPackage.delete({ where: { countryCode: code.toUpperCase() } });
  }

  // Seed a USD default package from the current global plans if none exists.
  async ensureDefault() {
    const existing = await this.getDefault();
    if (existing) return existing;
    const plans = await planService.getAllPlans();
    const prices = {};
    for (const p of plans) {
      if (!p.key) continue;
      prices[p.key] = { monthly: p.monthlyPriceUSD || 0, yearly: p.yearlyPriceUSD || 0 };
    }
    return prisma.countryPackage.create({
      data: {
        countryCode: 'US',
        countryName: 'United States',
        currency: 'USD',
        isDefault: true,
        isActive: true,
        prices,
      },
    });
  }

  // Resolve the package for a country → returns localized plans (base features +
  // overridden price/currency). Falls back to the default, then to raw USD plans.
  async resolvePackage(countryCode) {
    const basePlans = await planService.getAllPlans();

    let pkg = countryCode ? await this.findByCode(countryCode) : null;
    if (!pkg || !pkg.isActive) pkg = await this.getDefault();

    // No package configured at all → raw global plans, defaulting to USD prices.
    if (!pkg) {
      const plans = basePlans.map((p) => ({
        ...p,
        currency: 'USD',
        priceMonthly: p.monthlyPriceUSD || 0,
        priceYearly: p.yearlyPriceUSD || 0,
      }));
      return { country: countryCode || null, currency: 'USD', source: 'plans', plans };
    }

    const overrides = pkg.prices || {};
    const plans = basePlans.map((p) => {
      const o = overrides[p.key] || {};
      return {
        ...p,
        currency: pkg.currency,
        priceMonthly: o.monthly != null ? o.monthly : p.monthlyPriceUSD || 0,
        priceYearly: o.yearly != null ? o.yearly : p.yearlyPriceUSD || 0,
      };
    });

    const requested = (countryCode || '').toUpperCase();
    return {
      country: pkg.countryCode,
      currency: pkg.currency,
      source: pkg.countryCode === requested ? 'country' : 'default',
      plans,
    };
  }
}

export default new CountryPackageService();
