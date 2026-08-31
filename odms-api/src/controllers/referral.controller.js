import config from '../config/index.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import auditService from '../services/audit.service.js';
import * as referralService from '../services/referral.service.js';

// ─── Master Admin (super_admin) ─────────────────────────────────────────────

export const getPlatformReferrals = catchAsync(async (req, res) => {
  const data = await referralService.getPlatformReferrals({ status: req.query.status });
  res.json(new ApiResponse(200, data, 'Referrals retrieved'));
});

export const updateReferralConfig = catchAsync(async (req, res) => {
  const { enabled, bonusDays, maxStackedDays } = req.body;
  const { config: saved, changes } = await referralService.updateConfig({
    enabled,
    bonusDays,
    maxStackedDays,
  });

  // Referral settings decide who gets free time — every change is auditable.
  const parts = [];
  if (changes.enabledChanged) parts.push(changes.enabled ? 'programme enabled' : 'programme disabled');
  if (changes.bonusChanged) parts.push(`bonus set to ${saved.bonusDays} days`);
  if (changes.capChanged) parts.push(`stacked cap set to ${saved.maxStackedDays} days`);

  if (parts.length) {
    auditService
      .createAuditLog({
        orgId: req.user.orgId,
        userId: req.user.id,
        action: changes.enabledChanged
          ? `referral.${changes.enabled ? 'enabled' : 'disabled'}`
          : 'referral.config_updated',
        entityType: 'ReferralProgram',
        entityId: 'platform',
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        details: { changes: parts },
      })
      .catch(() => {
        // Never fail the save because the audit write failed.
      });
  }

  res.json(new ApiResponse(200, saved, 'Referral settings updated successfully'));
});

/** Void a referral + claw back granted days (refund, fake signup, etc.). */
export const voidReferral = catchAsync(async (req, res) => {
  const { reason } = req.body || {};
  const updated = await referralService.voidReferral(req.params.id, reason);

  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: 'referral.voided',
      entityType: 'Referral',
      entityId: req.params.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details: { reason: reason || '' },
    })
    .catch(() => {});

  res.json(new ApiResponse(200, updated, 'Referral voided'));
});

// ─── Organisation ───────────────────────────────────────────────────────────

export const getMyReferrals = catchAsync(async (req, res) => {
  const data = await referralService.getMyReferrals(req.user.orgId);
  // Build the shareable link here rather than in the DB: the frontend URL is
  // deployment config, not org data, so it must never be baked into a record.
  const referralLink = `${config.frontendUrl.replace(/\/$/, '')}/register?ref=${data.code}`;
  res.json(new ApiResponse(200, { ...data, referralLink }, 'Referral details retrieved'));
});
