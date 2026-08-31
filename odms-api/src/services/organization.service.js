import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { generateSlug, generatePassword, formatPaginationResponse, paginate } from '../utils/helpers.js';
import { ROLES, DEFAULT_PERMISSIONS, PLAN_LIMITS } from '../utils/constants.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import emailService from './email.service.js';
import planService from './plan.service.js';
import { getSystemSettings } from '../utils/systemSettings.js';
import { getIO } from '../config/socket.js';

class OrganizationService {
  /**
   * Is this contact number already used by any active/inactive user?
   * Compared by DIGITS ONLY so "+91 8989898944" and "8989898944" match.
   */
  async _isPhoneTaken(phone, excludeUserId = null) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return false;
    // Match the last 10 digits (the national number) to ignore country-code
    // formatting differences. `contains` on the stored phone string.
    const national = digits.slice(-10);
    const candidates = await prisma.user.findMany({
      where: {
        phone: { contains: national },
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      },
      select: { id: true, phone: true },
    });
    return candidates.some(
      (u) => String(u.phone || '').replace(/\D/g, '').slice(-10) === national,
    );
  }

  /**
   * Pre-registration availability check used by the public register form so the
   * user sees "already exists" BEFORE completing registration.
   */
  async checkAvailability({ email, phone }) {
    let emailTaken = false;
    let phoneTaken = false;

    if (email && email.trim()) {
      const normalizedEmail = email.trim().toLowerCase();
      // Exact match, not `mode: 'insensitive'` — see createOrganization below:
      // insensitive mode is an unescaped regex on MongoDB and misses any
      // plus-addressed email, wrongly reporting it as available.
      const u = await prisma.user.findFirst({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      emailTaken = !!u;
    }
    if (phone && phone.trim()) {
      phoneTaken = await this._isPhoneTaken(phone);
    }
    return { emailTaken, phoneTaken };
  }

  /**
   * Create a new organization with admin user and default roles
   * Only Super Admin can call this
   */
  async createOrganization({ orgName, adminFirstName, adminLastName, adminEmail, adminPhone, subscriptionPlan, billingCycle, source = 'admin' }) {
    // Normalise the admin email to lowercase so the account is stored
    // consistently and case never affects login or the unique-email constraint.
    adminEmail = (adminEmail || '').trim().toLowerCase();
    // Validate the chosen plan key actually exists (built-in OR custom from
    // Plan Management). 'free'/'enterprise' are always valid built-ins; any
    // other key must be present and active in the plans collection.
    const planKeyIn = subscriptionPlan || 'free';
    if (planKeyIn !== 'free' && planKeyIn !== 'enterprise') {
      let validKeys = [];
      try {
        const allPlans = await planService.getAllPlans();
        validKeys = (allPlans || []).map((p) => p.key).filter(Boolean);
      } catch {
        validKeys = [];
      }
      const builtIns = ['free', 'starter', 'professional', 'enterprise'];
      if (!validKeys.includes(planKeyIn) && !builtIns.includes(planKeyIn)) {
        throw new ApiError(400, `The selected plan "${planKeyIn}" is not available. Please choose a valid plan.`);
      }
    }

    const slug = generateSlug(orgName);

    // Check if org slug already exists
    const existingOrg = await prisma.organization.findFirst({ where: { slug } });
    if (existingOrg) {
      throw new ApiError(409, 'An organisation with this name already exists. Please use a different name.');
    }

    // Email is globally unique — reject if it's already used by ANY user
    // (including the platform/super-admin account). `adminEmail` is lowercased
    // above and every write path normalises the same way, so an exact match is
    // a complete check.
    //
    // NOT `mode: 'insensitive'`: Prisma compiles it to an UNESCAPED regex on
    // MongoDB, so plus-addressed emails ("qa+25@gmail.com") never matched and
    // this guard silently let a duplicate account through — the direct cause of
    // the duplicate rows that stop the unique index on `email` from building.
    const existingUser = await prisma.user.findFirst({
      where: { email: adminEmail },
    });
    // One email, many organisations: if the email already belongs to someone,
    // link that existing identity as the new org's admin via a Membership (one
    // login, many companies) instead of rejecting. Allowed for a Master Admin
    // (source 'admin') AND public self-registration (source 'self_registered'),
    // so a person can register additional companies under the same email.
    // NOTE: linking never issues a new password — the new org is attached to the
    // identity that already owns that email, so it can only be opened by whoever
    // controls that existing login.
    const linkExistingAdmin = !!existingUser && (source === 'admin' || source === 'self_registered');
    if (existingUser && !linkExistingAdmin) {
      throw new ApiError(409, 'An account with this Email ID already exists. Please use a different Email ID.');
    }

    // Check if admin email is already used as an organisation email (excluding
    // platform-admin). Skipped when linking — the existing person's own home org
    // legitimately carries this address.
    if (!linkExistingAdmin) {
      const existingOrgEmail = await prisma.organization.findFirst({
        where: {
          email: adminEmail,
          slug: { not: 'platform-admin' },
        },
      });
      if (existingOrgEmail) {
        throw new ApiError(409, 'This Email ID is already associated with another organisation. Please use a different Email ID.');
      }
    }

    // Contact number must be unique across accounts (compared by digits only so
    // formatting/spacing differences don't let duplicates slip through). Skipped
    // when linking — the existing person's own number would match itself.
    if (adminPhone && adminPhone.trim() && !linkExistingAdmin) {
      const taken = await this._isPhoneTaken(adminPhone);
      if (taken) {
        throw new ApiError(409, 'This contact number is already registered with another account. Please use a different number.');
      }
    }

    // Validate the chosen plan actually exists (plans are dynamic — super admin
    // can add/remove custom plans). Use a raw command because plan docs are
    // written via $runCommandRaw (dates stored as strings), which the typed
    // Prisma client can't deserialize. Falls back to 'free' if none supplied.
    const requestedPlanKey = subscriptionPlan || 'free';
    const planLookup = await prisma.$runCommandRaw({
      find: 'plans',
      filter: { key: requestedPlanKey },
      limit: 1,
    });
    if (!planLookup.cursor?.firstBatch?.length) {
      throw new ApiError(400, `The selected plan "${requestedPlanKey}" is not available. Please choose a valid plan.`);
    }

    // Generate a random password for the org admin
    const plainPassword = generatePassword(12);
    const hashedPassword = await bcrypt.hash(plainPassword, 12);


    // Set subscription status — use dynamic trialDays from system settings
    const isPaid = subscriptionPlan && subscriptionPlan !== 'free' && subscriptionPlan !== 'enterprise';
    const { trialDays } = await getSystemSettings();
    const trialEndsAt = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);

    // Resolve storage limit from plan
    // Enterprise has maxStorageBytes: null (unlimited) — schema is non-nullable Float so we skip setting it,
    // billing service detects unlimited by checking PLAN_LIMITS at query time
    const planKey = subscriptionPlan || 'free';
    const planLimits = PLAN_LIMITS[planKey] || PLAN_LIMITS.free;
    const orgStorageLimit = planLimits.maxStorageBytes ?? undefined; // undefined = don't set, use schema default

    // Create the organization
    const org = await prisma.organization.create({
      data: {
        name: orgName,
        slug,
        email: adminEmail,
        phone: adminPhone || null,
        subscriptionPlan: planKey,
        source,
        // Email verification is skipped — every org is pre-verified and can log
        // in immediately. (Was: self-registered orgs had to verify via email.)
        emailVerified: true,
        emailVerifyToken: null,
        emailVerifyExpires: null,
        // The free plan is free forever — it has no trial. So free-plan orgs go
        // straight to 'active'; only paid-plan self-registrations get a trial.
        subscriptionStatus: source === 'admin' || planKey === 'free' ? 'active' : 'trial',
        trialEndsAt: source === 'self_registered' && planKey !== 'free' ? trialEndsAt : null,
        // Use admin-supplied billingCycle, default to monthly. Accept only
        // 'monthly' or 'yearly' — anything else falls back to monthly.
        billingCycle: billingCycle === 'yearly' ? 'yearly' : 'monthly',
        storageLimit: orgStorageLimit,
      },
    });

    // Create default roles for the organization
    const orgAdminRole = await prisma.role.create({
      data: {
        orgId: org.id,
        name: ROLES.ORG_ADMIN,
        permissions: DEFAULT_PERMISSIONS.org_admin,
        isDefault: false,
        isSystem: true,
      },
    });

    await prisma.role.create({
      data: {
        orgId: org.id,
        name: ROLES.HR,
        permissions: DEFAULT_PERMISSIONS.hr,
        isDefault: false,
        isSystem: true,
      },
    });

    await prisma.role.create({
      data: {
        orgId: org.id,
        name: ROLES.MANAGER,
        permissions: DEFAULT_PERMISSIONS.manager,
        isDefault: false,
        isSystem: true,
      },
    });

    await prisma.role.create({
      data: {
        orgId: org.id,
        name: ROLES.EMPLOYEE,
        permissions: DEFAULT_PERMISSIONS.employee,
        isDefault: false,
        isSystem: true,
      },
    });

    // Create the org admin — either link an existing identity via a membership
    // (company switcher) or create a brand-new admin account.
    let adminUser;
    if (linkExistingAdmin) {
      // Existing person becomes this org's admin via a Membership. No new
      // account and no credentials email — they already have a login and will
      // find this company in their header switcher.
      await prisma.membership.create({
        data: {
          userId: existingUser.id,
          orgId: org.id,
          roleId: orgAdminRole.id,
          status: 'active',
          isDefault: false,
        },
      });
      adminUser = existingUser;

      // Notify them WITHOUT a password — they keep their single login and just
      // gain access to this new company via the switcher (fire-and-forget).
      emailService.sendAddedToOrganisation({
        to: existingUser.email,
        firstName: existingUser.firstName,
        lastName: existingUser.lastName,
        orgName,
        roleName: ROLES.ORG_ADMIN,
      }).catch((e) => console.error('Added-to-organisation email failed:', e.message));
    } else {
      adminUser = await prisma.user.create({
        data: {
          orgId: org.id,
          email: adminEmail,
          password: hashedPassword,
          firstName: adminFirstName,
          lastName: adminLastName,
          phone: adminPhone || null,
          roleId: orgAdminRole.id,
          status: 'active',
        },
      });

      // Home membership for the switcher — every account has one for its own org
      // so that org shows in the header company switcher.
      await prisma.membership.create({
        data: {
          userId: adminUser.id,
          orgId: org.id,
          roleId: orgAdminRole.id,
          status: 'active',
          isDefault: true,
        },
      });

      // Send credentials via email — fire-and-forget so a slow/failing SMTP
      // server never blocks the response. Failures are non-fatal.
      emailService.sendOrgAdminCredentials({
        to: adminEmail,
        orgName,
        orgSlug: slug,
        password: plainPassword,
        firstName: adminFirstName,
        lastName: adminLastName,
      }).catch((e) => console.error('Org admin credentials email failed:', e.message));
    }

    // Email verification skipped — no verification email is sent. The admin
    // still receives their login credentials in the separate credentials email
    // (sent elsewhere) and can sign in right away.

    return {
      organization: org,
      admin: {
        id: adminUser.id,
        email: adminUser.email,
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
      },
    };
  }

  /**
   * Get all organizations with counts (paginated)
   */
  async getAllOrganizations({ page = 1, limit = 20, search, status }) {
    const { skip, take } = paginate(page, limit);

    const where = {};

    // Trim so a pasted value with stray leading/trailing whitespace (common
    // when copying an email) still matches. Search covers name, slug, AND
    // the contact email — all case-insensitive.
    // Escape regex metacharacters: Prisma's MongoDB `contains` compiles to a
    // regex, so an unescaped `+` (e.g. in "name+2@gmail.com") would act as a
    // quantifier and never match the literal `+`.
    const q = escapeRegex(typeof search === 'string' ? search.trim() : '');
    if (q) {
      // Match ONLY the columns shown in the table — name, slug, and the org's
      // own Email ID. Previously this also matched ANY member's email, which
      // surfaced an org whose displayed Email ID didn't contain the search term
      // (e.g. searching a member's address returned the platform-admin org),
      // reading as a mismatch. To find an org by a member's email, use the
      // All Users page instead.
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
      ];
    }

    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'inactive') {
      where.isActive = false;
    }

    const [organizations, total] = await Promise.all([
      prisma.organization.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              users: true,
              documents: true,
            },
          },
          users: {
            take: 1,
            orderBy: { createdAt: 'asc' },
            select: { phone: true },
          },
        },
      }).then(orgs => orgs.map(org => {
        const adminPhone = org.users?.[0]?.phone || null;
        const { users, ...rest } = org;
        return { ...rest, phone: org.phone || adminPhone };
      })),
      prisma.organization.count({ where }),
    ]);

    return formatPaginationResponse(organizations, total, page, limit);
  }

  /**
   * Get organization by ID with stats
   */
  async getOrganizationById(id) {
    const org = await prisma.organization.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            departments: true,
            folders: true,
          },
        },
      },
    });

    if (!org) {
      throw new ApiError(404, 'Organisation not found');
    }

    return org;
  }

  /**
   * Update organization details
   */
  async updateOrganization(id, data) {
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) {
      throw new ApiError(404, 'Organisation not found');
    }

    // Self-registered orgs manage themselves — super admin cannot edit their profile
    if (org.source === 'self_registered') {
      throw new ApiError(403, 'Self-registered organisations can only be edited by their own admin.');
    }

    // If name is changing, update slug too
    const updateData = { ...data };
    if (data.name && data.name !== org.name) {
      const newSlug = generateSlug(data.name);
      const existingSlug = await prisma.organization.findFirst({
        where: { slug: newSlug, id: { not: id } },
      });
      if (existingSlug) {
        throw new ApiError(409, 'An organisation with this name already exists. Please use a different name.');
      }
      updateData.slug = newSlug;
    }

    return prisma.organization.update({
      where: { id },
      data: updateData,
    });
  }

  /**
   * Suspend (deactivate) an organization
   */
  async suspendOrganization(id) {
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) {
      throw new ApiError(404, 'Organisation not found');
    }

    // Prevent suspending the platform admin org
    if (org.slug === 'platform-admin') {
      throw new ApiError(400, 'Cannot suspend the platform admin organization');
    }

    if (!org.isActive) {
      throw new ApiError(400, 'Organisation is already suspended');
    }

    const updated = await prisma.organization.update({
      where: { id },
      data: { isActive: false },
    });

    // Notify every member of the org that it was suspended (best-effort).
    try {
      const members = await prisma.user.findMany({
        where: { orgId: id },
        select: { email: true, firstName: true },
      });
      await Promise.allSettled(
        members.map((u) =>
          emailService.sendAccountStatusChanged({
            to: u.email,
            firstName: u.firstName,
            orgName: org.name,
            active: false,
            scope: 'organisation',
          }),
        ),
      );
    } catch {
      // Email may fail — the status change still stands.
    }

    return updated;
  }

  /**
   * Permanently delete an organization and ALL its data
   */
  async deleteOrganization(id) {
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) {
      throw new ApiError(404, 'Organisation not found');
    }

    if (org.slug === 'platform-admin') {
      throw new ApiError(400, 'Cannot delete the platform admin organization');
    }

    // Collect IDs for tables without direct orgId
    const documentIds = (
      await prisma.document.findMany({ where: { orgId: id }, select: { id: true } })
    ).map((d) => d.id);

    const userIds = (
      await prisma.user.findMany({ where: { orgId: id }, select: { id: true } })
    ).map((u) => u.id);

    const workflowIds = (
      await prisma.approvalWorkflow.findMany({ where: { orgId: id }, select: { id: true } })
    ).map((w) => w.id);

    // Delete in dependency order (children first)
    if (workflowIds.length > 0) {
      await prisma.approvalStep.deleteMany({ where: { workflowId: { in: workflowIds } } });
    }
    await prisma.approvalWorkflow.deleteMany({ where: { orgId: id } });

    if (documentIds.length > 0) {
      await prisma.renewalHistory.deleteMany({ where: { documentId: { in: documentIds } } });
      await prisma.documentVersion.deleteMany({ where: { documentId: { in: documentIds } } });
    }

    await prisma.renewalReminder.deleteMany({ where: { orgId: id } });
    await prisma.signatureRequest.deleteMany({ where: { orgId: id } });

    if (userIds.length > 0) {
      await prisma.userSignature.deleteMany({ where: { userId: { in: userIds } } });
    }

    await prisma.sharedLink.deleteMany({ where: { orgId: id } });

    // Comments have self-referencing — clear parentId first
    await prisma.comment.updateMany({ where: { orgId: id }, data: { parentId: null } });
    await prisma.comment.deleteMany({ where: { orgId: id } });

    await prisma.notification.deleteMany({ where: { orgId: id } });
    await prisma.auditLog.deleteMany({ where: { orgId: id } });
    await prisma.orgSetting.deleteMany({ where: { orgId: id } });
    // Secure Documents/Folders access grants (Phase 1/2) — clear before their
    // documents/folders so no orphaned ACL rows are left behind.
    await prisma.documentAccess.deleteMany({ where: { orgId: id } });
    await prisma.document.deleteMany({ where: { orgId: id } });

    // Folders & Categories have self-referencing
    await prisma.folderAccess.deleteMany({ where: { orgId: id } });
    await prisma.folder.updateMany({ where: { orgId: id }, data: { parentId: null } });
    await prisma.folder.deleteMany({ where: { orgId: id } });
    await prisma.category.updateMany({ where: { orgId: id }, data: { parentId: null } });
    await prisma.category.deleteMany({ where: { orgId: id } });

    await prisma.tag.deleteMany({ where: { orgId: id } });

    // Support tickets — their replies cascade via onDelete: Cascade. Deleted
    // BEFORE users because a reply's author and a ticket's creator are REQUIRED
    // User relations, so the user deletion below would otherwise fail.
    await prisma.supportTicket.deleteMany({ where: { orgId: id } });

    // These hold REQUIRED relations to the organisation and must be removed, or
    // the final organization.delete() throws (e.g. "would violate the required
    // relation 'OrgPolicyToOrganization'"). A Referral is linked from BOTH sides.
    await prisma.orgPolicy.deleteMany({ where: { orgId: id } });
    await prisma.invoice.deleteMany({ where: { orgId: id } });
    await prisma.referral.deleteMany({
      where: { OR: [{ referrerOrgId: id }, { referredOrgId: id }] },
    });

    // Visitor analytics + email logs use OPTIONAL org relations (they would not
    // block the delete), but are cleared here so no orphaned rows are left behind.
    await prisma.visitorLog.deleteMany({ where: { orgId: id } });
    await prisma.visitorSession.deleteMany({ where: { orgId: id } });
    await prisma.emailLog.deleteMany({ where: { orgId: id } });

    // Remove company-switcher memberships before deleting users/departments/
    // roles/org. Membership holds a REQUIRED relation to BOTH User and
    // Organization (and optional ones to Role/Department), so any surviving row
    // makes user.deleteMany()/organization.delete() throw "would violate the
    // required relation 'MembershipToUser'". Clear both the memberships INTO
    // this org AND any memberships this org's users hold in OTHER orgs.
    await prisma.membership.deleteMany({
      where: { OR: [{ orgId: id }, ...(userIds.length ? [{ userId: { in: userIds } }] : [])] },
    });

    // Unlink users from departments/roles before deleting
    await prisma.user.updateMany({ where: { orgId: id }, data: { departmentId: null, roleId: null } });
    await prisma.department.deleteMany({ where: { orgId: id } });
    await prisma.user.deleteMany({ where: { orgId: id } });
    await prisma.role.deleteMany({ where: { orgId: id } });

    // Finally delete the organization
    await prisma.organization.delete({ where: { id } });

    return { deleted: true, name: org.name };
  }

  /**
   * Activate (reactivate) an organization
   */
  async activateOrganization(id) {
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) {
      throw new ApiError(404, 'Organisation not found');
    }

    if (org.isActive) {
      throw new ApiError(400, 'Organisation is already active');
    }

    const updated = await prisma.organization.update({
      where: { id },
      data: { isActive: true },
    });

    // Notify every member of the org that it was reactivated (best-effort).
    try {
      const members = await prisma.user.findMany({
        where: { orgId: id },
        select: { email: true, firstName: true },
      });
      await Promise.allSettled(
        members.map((u) =>
          emailService.sendAccountStatusChanged({
            to: u.email,
            firstName: u.firstName,
            orgName: org.name,
            active: true,
            scope: 'organisation',
          }),
        ),
      );
    } catch {
      // Email may fail — the status change still stands.
    }

    return updated;
  }
  /**
   * Reset the org admin's password and 2FA, then email new credentials.
   */
  async resetOrgAdminPassword(orgId) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new ApiError(404, 'Organisation not found');

    // A suspended organisation's account operations are restricted — refuse to
    // issue new credentials until it is reactivated.
    if (!org.isActive) {
      throw new ApiError(400, 'Cannot reset the password for a suspended organisation. Please reactivate it first.');
    }

    // Find the org_admin user for this organization
    const adminUser = await prisma.user.findFirst({
      where: { orgId },
      include: { role: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!adminUser) throw new ApiError(404, 'No admin user found for this organization');

    const plainPassword = generatePassword(12);
    const hashedPassword = await bcrypt.hash(plainPassword, 12);

    await prisma.user.update({
      where: { id: adminUser.id },
      data: {
        password: hashedPassword,
        is2faEnabled: false,
        twofaSecret: null,
        twofaPendingSecret: null,
        lastTwofaStep: null,
        passwordChangedAt: new Date(),
      },
    });

    // Force-logout the admin's active session(s): their old JWT is still valid
    // after a password change, so push a socket event the client uses to clear
    // its session and redirect to login (same mechanism as resendCredentials).
    try {
      getIO().to(`user:${adminUser.id}`).emit('account-deactivated', {
        message: 'Your password was reset by an administrator. Please log in again with the new password.',
      });
    } catch {
      // Socket not initialised — the email with the new password still goes out.
    }

    // Send new credentials via email
    try {
      await emailService.sendOrgAdminCredentials({
        to: adminUser.email,
        orgName: org.name,
        orgSlug: org.slug,
        password: plainPassword,
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
        isReset: true,
      });
    } catch {
      // Email may fail in dev but password is still reset
    }

    return {
      email: adminUser.email,
      name: `${adminUser.firstName} ${adminUser.lastName}`,
      message: `Password reset for ${adminUser.email}. New credentials sent via email.`,
    };
  }
  async verifyEmail(token) {
    const org = await prisma.organization.findFirst({
      where: {
        emailVerifyToken: token,
        emailVerifyExpires: { gt: new Date() },
        emailVerified: false,
      },
    });

    if (!org) {
      throw new ApiError(400, 'Invalid or expired verification link. Please register again.');
    }

    await prisma.organization.update({
      where: { id: org.id },
      data: {
        emailVerified: true,
        emailVerifyToken: null,
        emailVerifyExpires: null,
      },
    });

    return {
      verified: true,
      orgSlug: org.slug,
      plan: org.subscriptionPlan,
      subscriptionStatus: org.subscriptionStatus,
    };
  }

  async changePlan(orgId, { plan, billingCycle = 'monthly' }) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new ApiError(404, 'Organisation not found');

    const validPlans = ['free', 'starter', 'professional', 'enterprise'];
    if (!validPlans.includes(plan)) throw new ApiError(400, 'Invalid plan');

    // Update storage limit based on plan
    const limits = PLAN_LIMITS[plan];
    const storageLimit = limits?.maxStorageBytes || 10 * 1024 ** 3; // 10 GB fallback

    return prisma.organization.update({
      where: { id: orgId },
      data: {
        subscriptionPlan: plan,
        billingCycle,
        storageLimit: (limits?.maxStorageBytes !== null && limits?.maxStorageBytes !== undefined) ? limits.maxStorageBytes : 1024 ** 4, // 1 TB (enterprise/unlimited)
        subscriptionStatus: plan === 'free' ? 'active' : org.subscriptionStatus,
      },
    });
  }

  async activateSubscription(orgId, { plan, razorpayOrderId, razorpayPaymentId, billingCycle }) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new ApiError(404, 'Organisation not found');

    const now = new Date();
    const periodEnd = new Date(now);
    if (billingCycle === 'yearly') {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    // Use the target plan passed in, fall back to current org plan
    const targetPlan = plan || org.subscriptionPlan;

    // Update storage limit based on target plan (Float — no BigInt)
    const limits = PLAN_LIMITS[targetPlan];
    const storageLimit = (limits?.maxStorageBytes !== null && limits?.maxStorageBytes !== undefined)
      ? limits.maxStorageBytes
      : 1024 ** 4; // 1 TB for enterprise (unlimited)

    return prisma.organization.update({
      where: { id: orgId },
      data: {
        subscriptionPlan: targetPlan,
        subscriptionStatus: 'active',
        billingCycle: billingCycle || 'monthly',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        razorpayOrderId,
        razorpayPaymentId,
        storageLimit,
      },
    });
  }
}

export default new OrganizationService();
