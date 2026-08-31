import organizationService from '../services/organization.service.js';
import planService from '../services/plan.service.js';
import countryPackageService from '../services/countryPackage.service.js';
import { detectCountry } from '../utils/geo.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import { getSystemSettings } from '../utils/systemSettings.js';
import { getPublicStatus as getGoogleSsoPublicStatus } from '../services/googleSso.service.js';
import { attachReferral } from '../services/referral.service.js';

/**
 * Public self-registration endpoint — called by marketing website or /register page
 * Creates org with source: 'self_registered'
 */
export const registerOrganization = catchAsync(async (req, res) => {
  const result = await organizationService.createOrganization({
    ...req.body,
    source: 'self_registered',
  });

  // Attribute the signup if it came through /register?ref=<code>. Awaited so a
  // referral is never lost to a race, but attachReferral swallows its own
  // errors — a referral problem must not fail a registration that succeeded.
  const refCode = req.body?.ref || req.query?.ref;
  if (refCode && result?.organization?.id) {
    await attachReferral(result.organization.id, refCode);
  }

  res.status(201).json(new ApiResponse(201, result, 'Registration successful! Your login credentials have been emailed to you — you can sign in right away.'));
});

export const checkAvailability = catchAsync(async (req, res) => {
  const { email, phone } = req.body;
  const result = await organizationService.checkAvailability({ email, phone });
  res.json(new ApiResponse(200, result, 'Availability checked.'));
});

export const verifyEmail = catchAsync(async (req, res) => {
  const { token } = req.query;
  if (!token) throw new ApiError(400, 'Verification token is required');
  const result = await organizationService.verifyEmail(token);
  res.json(new ApiResponse(200, result, 'Email verified successfully!'));
});

export const getPublicPlans = catchAsync(async (req, res) => {
  // Country-wise pricing: prefer explicit ?country=, else auto-detect from the
  // request (CDN header). Resolver returns the global plans with this country's
  // price/currency, or the USD default if no package exists — a valid plan is
  // always returned. Response keeps the `{ plans }` shape (Pricing.jsx) and adds
  // resolved currency/country.
  //
  // `packages` is the full list of active country packages — used by the
  // Upgrade Plan modal in the dashboard to render a per-country price
  // breakdown under each plan card ("CA: Monthly CA$100 / Yearly CA$100",
  // etc.), matching the admin Plans page. Customer-facing pricing pages
  // can ignore this field; they only need `plans`.
  const country = (req.query.country || detectCountry(req) || '').toUpperCase() || null;
  const [resolved, allPackages] = await Promise.all([
    countryPackageService.resolvePackage(country),
    countryPackageService.getAll(),
  ]);
  const packages = (allPackages || []).filter((p) => p.isActive !== false);
  res.json(
    new ApiResponse(
      200,
      {
        plans: resolved.plans,
        currency: resolved.currency,
        country: resolved.country,
        packages,
      },
      'Plans retrieved',
    ),
  );
});

/**
 * Public system status — called by the frontend MaintenanceGate on every page
 * load (and on a polling interval). Returns just enough info to decide whether
 * to render the maintenance page, plus branding so the gate doesn't depend on
 * any authed call. Must remain unauthenticated and always return 200, even
 * when maintenance is active (the path is whitelisted in the middleware).
 */
export const getSystemStatus = catchAsync(async (req, res) => {
  const [settings, googleSsoStatus] = await Promise.all([
    getSystemSettings(),
    getGoogleSsoPublicStatus(),
  ]);

  // Mirror the middleware's window logic so the client sees the same truth.
  const now = Date.now();
  const startMs = settings.maintenanceStartAt
    ? new Date(settings.maintenanceStartAt).getTime()
    : null;
  const endMs = settings.maintenanceEndAt
    ? new Date(settings.maintenanceEndAt).getTime()
    : null;
  const inWindow =
    (!startMs || now >= startMs) && (!endMs || now <= endMs);
  const maintenanceActive = !!settings.maintenanceMode && inWindow;

  res.json(
    new ApiResponse(
      200,
      {
        maintenanceMode: maintenanceActive,
        maintenanceStartAt: settings.maintenanceStartAt || null,
        maintenanceEndAt: settings.maintenanceEndAt || null,
        platformName: settings.platformName || 'Dizola',
        supportEmail: settings.supportEmail || null,
        // Whether the login page should offer "Sign in with Google". True only
        // when the Super Admin has switched it on AND fully configured it, so
        // we never advertise a button that can't work.
        googleSsoEnabled: googleSsoStatus.enabled,
      },
      'System status retrieved'
    )
  );
});
