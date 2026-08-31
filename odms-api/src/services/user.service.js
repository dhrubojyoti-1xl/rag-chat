import bcrypt from "bcryptjs";
import prisma from "../config/database.js";
import ApiError from "../utils/ApiError.js";
import {
  generatePassword,
  formatPaginationResponse,
  paginate,
} from "../utils/helpers.js";
import emailService from "./email.service.js";
import notificationService from "./notification.service.js";
import { getIO } from "../config/socket.js";
import { PLAN_LIMITS, DEFAULT_PERMISSIONS } from "../utils/constants.js";

class UserService {
  /**
   * Minimal org directory for access-restriction pickers: active users (name +
   * email) and roles (name), scoped to the org. Intentionally available to any
   * authenticated member so they can share their own document/folder with
   * specific colleagues. The super_admin role is omitted — it bypasses access
   * checks anyway, so granting to it is meaningless.
   */
  async getOrgDirectory(orgId) {
    const [users, roles] = await Promise.all([
      prisma.user.findMany({
        where: { orgId, status: "active" },
        select: { id: true, firstName: true, lastName: true, email: true },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      }),
      prisma.role.findMany({
        where: { orgId, name: { not: "super_admin" } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);
    return { users, roles };
  }

  /**
   * Create a new user within an organization
   * Org Admin (or HR for employee role) can call this
   */
  async createUser({
    orgId,
    firstName,
    lastName,
    email,
    phone,
    roleName,
    departmentId,
  }) {
    // Normalise the email to lowercase so every account is stored consistently
    // and case can never affect login.
    email = (email || '').trim().toLowerCase();

    // Look up any existing account on this email (exact match — NOT
    // `mode: 'insensitive'`, which Prisma compiles to an unescaped regex on
    // MongoDB and misses plus-addressed emails).
    const existingUser = await prisma.user.findFirst({ where: { email } });

    // Same-org duplicate is a genuine error.
    if (existingUser && existingUser.orgId === orgId) {
      throw new ApiError(409, "A user with this email already exists in this organisation.");
    }

    // Find the role in this org (validates role exists) — case-insensitive lookup
    const allOrgRoles = await prisma.role.findMany({ where: { orgId } });
    const role = allOrgRoles.find(
      (r) =>
        r.name.toLowerCase() === roleName.toLowerCase() || r.id === roleName,
    );
    if (!role) {
      const availableRoles = allOrgRoles.map((r) => r.name).join(", ");
      throw new ApiError(
        404,
        `Role "${roleName}" not found. Available roles: ${availableRoles}`,
      );
    }

    // Prevent assigning super_admin role
    if (roleName === "super_admin") {
      throw new ApiError(400, "Cannot assign super_admin role");
    }

    // Org Admin is not assignable when creating a user (UI disables it too).
    if (role.name === "org_admin") {
      throw new ApiError(400, "The Org Admin role cannot be assigned when creating a user.");
    }

    const org = await prisma.organization.findUnique({ where: { id: orgId } });

    // Validate department if provided
    if (departmentId) {
      const dept = await prisma.department.findFirst({
        where: { id: departmentId, orgId },
      });
      if (!dept) {
        throw new ApiError(404, "Department not found in this organization");
      }
    }

    // Department is REQUIRED for department-scoped roles (everyone except
    // org_admin / hr / super_admin). Only enforced when the org actually has
    // departments to choose from — mirrors the Add User form.
    const ORG_WIDE_ROLES = ["org_admin", "hr", "super_admin"];
    if (!departmentId && !ORG_WIDE_ROLES.includes(role.name)) {
      const deptCount = await prisma.department.count({ where: { orgId } });
      if (deptCount > 0) {
        throw new ApiError(
          400,
          "A department is required for this role so the user can access documents.",
        );
      }
    }

    // ─── Company switcher: the email already belongs to someone in ANOTHER org.
    //     Add them to THIS org via a Membership (one login, many companies)
    //     instead of creating a second account. They pick this company from the
    //     header switcher; role/department here are per-membership. ───
    if (existingUser) {
      const already = await prisma.membership.findUnique({
        where: { userId_orgId: { userId: existingUser.id, orgId } },
      });
      if (already) {
        throw new ApiError(409, "This person is already a member of this organisation.");
      }
      await prisma.membership.create({
        data: {
          userId: existingUser.id,
          orgId,
          roleId: role.id,
          departmentId: departmentId || null,
          status: "active",
          isDefault: false,
        },
      });

      // Notify them WITHOUT a password — they keep their single login and just
      // gain access to this company via the switcher (fire-and-forget).
      emailService.sendAddedToOrganisation({
        to: existingUser.email,
        firstName: existingUser.firstName,
        lastName: existingUser.lastName,
        orgName: org.name,
        roleName: role.name,
      }).catch((e) => console.error("Added-to-organisation email failed:", e.message));

      // Return a user-list-shaped row (their existing identity + this org's role).
      // No new account and no credentials email — they already have a login.
      return {
        id: existingUser.id,
        email: existingUser.email,
        firstName: existingUser.firstName,
        lastName: existingUser.lastName,
        phone: existingUser.phone,
        status: existingUser.status,
        role: { id: role.id, name: role.name },
        department: departmentId ? { id: departmentId } : null,
        linkedFromOtherOrg: true,
      };
    }

    // ─── New account (email not used anywhere) ───
    // Check plan limits (applies to real accounts in this org).
    const limit = PLAN_LIMITS[org?.subscriptionPlan || 'free'];
    if (limit && limit.maxUsers !== null) {
      const userCount = await prisma.user.count({ where: { orgId } });
      if (userCount >= limit.maxUsers) {
        throw new ApiError(403, `Your ${org.subscriptionPlan} plan allows a maximum of ${limit.maxUsers} users. Please upgrade your plan to add more users.`);
      }
    }

    // Generate random password
    const plainPassword = generatePassword(12);
    const hashedPassword = await bcrypt.hash(plainPassword, 12);

    // Create user
    const user = await prisma.user.create({
      data: {
        orgId,
        email,
        password: hashedPassword,
        firstName,
        lastName,
        phone: phone || null,
        roleId: role.id,
        departmentId: departmentId || null,
        status: "active",
      },
      include: {
        role: true,
        department: true,
      },
    });

    // Home membership for the company switcher — every account gets one for its
    // own org so that org appears in the header switcher.
    await prisma.membership.create({
      data: {
        userId: user.id,
        orgId,
        roleId: role.id,
        departmentId: departmentId || null,
        status: "active",
        isDefault: true,
      },
    });

    // Send credentials via email
    await emailService.sendUserCredentials({
      to: email,
      orgName: org.name,
      orgSlug: org.slug,
      password: plainPassword,
      firstName,
      lastName,
      roleName,
      isNewAccount: true,
    });

    // Remove password from response
    const { password, twofaSecret, twofaPendingSecret, ...sanitizedUser } = user;
    return sanitizedUser;
  }

  // ─── Bulk user import (CSV/XLSX) ────────────────────────────────────────────

  /**
   * Validate a set of parsed rows WITHOUT creating anything (dry-run preview).
   * Each row: { firstName, lastName, email, role, department?, phone? }.
   * Returns per-row status + errors so the UI can show a preview before commit.
   */
  async bulkPreviewUsers(orgId, rawRows = []) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    const [roles, departments, orgUsers] = await Promise.all([
      prisma.role.findMany({ where: { orgId } }),
      prisma.department.findMany({ where: { orgId } }),
      prisma.user.findMany({ where: { orgId }, select: { email: true } }),
    ]);
    const roleByName = new Map(roles.map((r) => [r.name.toLowerCase(), r]));
    const deptByName = new Map(departments.map((d) => [d.name.toLowerCase(), d]));
    const orgEmails = new Set(orgUsers.map((u) => (u.email || '').toLowerCase()));
    const orgHasDepts = departments.length > 0;
    const ORG_WIDE_ROLES = ['org_admin', 'hr', 'super_admin'];

    const planLimit = PLAN_LIMITS[org?.subscriptionPlan || 'free'];
    const maxUsers = planLimit && planLimit.maxUsers !== null ? planLimit.maxUsers : null;
    const currentCount = orgUsers.length;

    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const seenInFile = new Set();
    let accepted = 0;
    const rows = [];

    (Array.isArray(rawRows) ? rawRows : []).forEach((r, i) => {
      const firstName = String(r?.firstName ?? '').trim();
      const lastName = String(r?.lastName ?? '').trim();
      const email = String(r?.email ?? '').trim().toLowerCase();
      const roleName = String(r?.role ?? '').trim();
      const departmentName = String(r?.department ?? '').trim();
      const phone = String(r?.phone ?? '').trim();
      const errors = [];

      if (!firstName) errors.push('First name is required.');
      if (!lastName) errors.push('Last name is required.');
      if (!email) errors.push('Email is required.');
      else if (!emailRe.test(email)) errors.push('Invalid email format.');
      if (!roleName) errors.push('Role is required.');

      if (email && seenInFile.has(email)) errors.push('Duplicate email within the file.');
      if (email) seenInFile.add(email);
      if (email && orgEmails.has(email)) errors.push('A user with this email already exists in this organisation.');

      const notes = [];
      // Role: an existing name resolves; an unknown name is NOT an error — it will
      // be auto-created (with default permissions) on import. super_admin/org_admin
      // are reserved and can never be created/assigned from a sheet.
      let role = null;
      const roleLower = roleName.toLowerCase();
      if (roleName) {
        if (roleLower === 'super_admin' || roleLower === 'org_admin') {
          errors.push(`Role "${roleName}" cannot be assigned here.`);
        } else {
          role = roleByName.get(roleLower);
          if (!role) notes.push(`New role "${roleName}" will be created (with default permissions).`);
        }
      }
      // A new custom role is department-scoped by definition (only org_admin/hr are
      // org-wide), so treat unknown roles as scoped for the department requirement.
      const isOrgWideRole = role ? ORG_WIDE_ROLES.includes(role.name) : false;

      // Department: an existing name resolves; an unknown name is NOT an error —
      // it will be auto-created on import (noted so the admin knows).
      if (departmentName) {
        const dept = deptByName.get(departmentName.toLowerCase());
        if (!dept) notes.push(`New department "${departmentName}" will be created.`);
      }
      // A dept-scoped role still needs SOME department when the org uses them —
      // but any name in the file (even a new one) satisfies it.
      if (roleName && !isOrgWideRole && !departmentName && orgHasDepts) {
        errors.push('A department is required for this role.');
      }

      let valid = errors.length === 0;
      if (valid && maxUsers !== null && currentCount + accepted >= maxUsers) {
        errors.push(`Exceeds your plan limit of ${maxUsers} users.`);
        valid = false;
      }
      if (valid) accepted += 1;

      rows.push({
        index: i + 1,
        firstName, lastName, email, role: roleName, department: departmentName, phone,
        valid, errors, notes,
      });
    });

    const validCount = rows.filter((r) => r.valid).length;
    return {
      rows,
      summary: { total: rows.length, valid: validCount, invalid: rows.length - validCount },
    };
  }

  /**
   * Create users from parsed rows. Reuses createUser (password + credentials
   * email + plan-limit enforcement) per row; a failing row is skipped and
   * reported, never aborting the whole batch.
   */
  async bulkCreateUsers(orgId, createdBy, rawRows = []) {
    const rows = Array.isArray(rawRows) ? rawRows : [];

    // Resolve departments, AUTO-CREATING any name in the sheet that doesn't yet
    // exist (case-insensitive) so bulk onboarding doesn't require setting them up
    // first. Done once up front, before user creation.
    const existing = await prisma.department.findMany({ where: { orgId }, select: { id: true, name: true } });
    const deptByName = new Map(existing.map((d) => [d.name.toLowerCase(), d.id]));
    const wantedNames = [...new Set(rows.map((r) => String(r?.department ?? '').trim()).filter(Boolean))];
    const createdDepartments = [];
    for (const name of wantedNames) {
      if (deptByName.has(name.toLowerCase())) continue;
      try {
        const dept = await prisma.department.create({ data: { orgId, name } });
        deptByName.set(name.toLowerCase(), dept.id);
        createdDepartments.push(name);
      } catch {
        // Concurrent create or a case/unique conflict — re-fetch and use it.
        const found = await prisma.department.findFirst({
          where: { orgId, name: { equals: name, mode: 'insensitive' } },
        });
        if (found) deptByName.set(name.toLowerCase(), found.id);
      }
    }

    // Auto-create ROLES named in the sheet that don't exist, with a sensible
    // default permission set (the employee baseline). Reserved system roles
    // (super_admin/org_admin) are never created here. createUser then resolves
    // each role by name. Admins can refine the new roles' permissions afterwards.
    const RESERVED_ROLES = new Set(['super_admin', 'org_admin']);
    const existingRoles = await prisma.role.findMany({ where: { orgId }, select: { name: true } });
    const roleNamesLower = new Set(existingRoles.map((r) => r.name.toLowerCase()));
    const wantedRoles = [...new Set(rows.map((r) => String(r?.role ?? '').trim()).filter(Boolean))];
    const createdRoles = [];
    for (const name of wantedRoles) {
      const lower = name.toLowerCase();
      if (RESERVED_ROLES.has(lower) || roleNamesLower.has(lower)) continue;
      try {
        await prisma.role.create({
          data: { orgId, name, permissions: DEFAULT_PERMISSIONS.employee || [], isSystem: false, isDefault: false },
        });
        roleNamesLower.add(lower);
        createdRoles.push(name);
      } catch {
        // Created concurrently / case conflict — createUser will still resolve it.
        roleNamesLower.add(lower);
      }
    }

    const created = [];
    const failed = [];
    for (const r of rows) {
      const email = String(r?.email ?? '').trim().toLowerCase();
      try {
        const deptName = String(r?.department ?? '').trim();
        const departmentId = deptName ? (deptByName.get(deptName.toLowerCase()) || null) : null;
        const user = await this.createUser({
          orgId,
          firstName: String(r?.firstName ?? '').trim(),
          lastName: String(r?.lastName ?? '').trim(),
          email,
          phone: r?.phone ? String(r.phone).trim() : null,
          roleName: String(r?.role ?? '').trim(),
          departmentId,
        });
        created.push({ email, id: user.id, linked: !!user.linkedFromOtherOrg });
      } catch (e) {
        failed.push({ email, error: e.message || 'Failed to create user.' });
      }
    }
    return {
      created,
      failed,
      createdDepartments,
      createdRoles,
      summary: {
        total: rows.length,
        created: created.length,
        failed: failed.length,
        departmentsCreated: createdDepartments.length,
        rolesCreated: createdRoles.length,
      },
    };
  }

  /**
   * Get all users in an organization (paginated)
   */
  async getAllUsers({
    orgId,
    page = 1,
    limit = 20,
    search,
    status,
    roleName,
    departmentId,
  }) {
    const { skip, take } = paginate(page, limit);

    const where = { orgId };

    if (search) {
      // Multi-token search across name + email columns. The old single-OR
      // pattern couldn't match "Hansika Motavani" because no single column
      // holds the whole string — firstName was "Hansika", lastName was
      // "Motavani". Split on whitespace and require every token to match
      // SOMEwhere on the row (AND of ORs), so "Hansika Motavani",
      // "Motavani Hansika", and "Hansika subodh.oriontech+50@gmail.com"
      // all resolve to the same user.
      const tokens = search.trim().split(/\s+/).filter(Boolean);
      if (tokens.length) {
        where.AND = tokens.map((token) => ({
          OR: [
            { firstName: { contains: token, mode: "insensitive" } },
            { lastName: { contains: token, mode: "insensitive" } },
            { email: { contains: token, mode: "insensitive" } },
          ],
        }));
      }
    }

    if (status) {
      where.status = status;
    }

    if (departmentId) {
      where.departmentId = departmentId;
    }

    // Filter by role name
    if (roleName) {
      const role = await prisma.role.findFirst({
        where: { name: roleName, orgId },
      });
      if (role) {
        where.roleId = role.id;
      }
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          avatar: true,
          status: true,
          is2faEnabled: true,
          twofaRequired: true,
          lastLogin: true,
          createdAt: true,
          updatedAt: true,
          role: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    // Company switcher: also surface people whose HOME org is elsewhere but who
    // have an active membership in THIS org (added via the switcher). They have
    // no User row here, so without this they'd be invisible/unmanageable. Shown
    // only on the unfiltered first page to keep pagination/search simple — the
    // number of such cross-org members is small in practice.
    let linkedUsers = [];
    if (page === 1 && !search && !status && !departmentId && !roleName) {
      const linked = await prisma.membership.findMany({
        where: { orgId, status: 'active', user: { orgId: { not: orgId } } },
        include: {
          user: {
            select: {
              id: true, email: true, firstName: true, lastName: true, phone: true,
              avatar: true, status: true, is2faEnabled: true, lastLogin: true,
              createdAt: true, updatedAt: true,
            },
          },
          role: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
        },
      });
      linkedUsers = linked
        .filter((m) => m.user)
        .map((m) => ({
          ...m.user,
          role: m.role,
          department: m.department,
          // Flag so the UI can badge them and skip destructive actions that
          // don't apply to a linked identity (they aren't owned by this org).
          linkedFromOtherOrg: true,
        }));
    }

    const merged = [...linkedUsers, ...users];
    return formatPaginationResponse(merged, total + linkedUsers.length, page, limit);
  }

  /**
   * Get single user by ID (scoped to org)
   */
  async getUserById(id, orgId) {
    const user = await prisma.user.findFirst({
      where: { id, orgId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        status: true,
        is2faEnabled: true,
        twofaRequired: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
        role: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    if (user) return user;

    // Linked member: their HOME org is elsewhere but they have an active
    // membership in THIS org (company switcher). They have no User row scoped to
    // this org, so the query above misses them and the Edit modal 404s. Resolve
    // them via the membership and overlay its role/department for THIS org —
    // exactly how getAllUsers surfaces linked members.
    const membership = await prisma.membership.findFirst({
      where: { userId: id, orgId, status: "active" },
      include: {
        user: {
          select: {
            id: true, email: true, firstName: true, lastName: true, phone: true,
            avatar: true, status: true, is2faEnabled: true, twofaRequired: true,
            lastLogin: true, createdAt: true, updatedAt: true,
          },
        },
        role: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    if (!membership || !membership.user) {
      throw new ApiError(404, "User not found");
    }

    return {
      ...membership.user,
      role: membership.role,
      department: membership.department,
      // Flag so the UI can badge them and skip actions that only apply to a
      // user owned by this org (their identity belongs to their home org).
      linkedFromOtherOrg: true,
    };
  }

  /**
   * Update a membership-linked member's access in THIS org (role / department /
   * status). Called by updateUser when the target has no User row here (their
   * home org is elsewhere). Only membership fields change — their shared identity
   * (name/phone) belongs to their home org and is left untouched.
   */
  async _updateLinkedMembership(userId, orgId, data) {
    const memData = {};

    // Role (by name or id, in this org).
    const roleKey = data.roleName || data.roleId;
    if (roleKey) {
      const allOrgRoles = await prisma.role.findMany({ where: { orgId } });
      const role = allOrgRoles.find(
        (r) => r.name.toLowerCase() === String(roleKey).toLowerCase() || r.id === roleKey,
      );
      if (!role) {
        const availableRoles = allOrgRoles.map((r) => r.name).join(", ");
        throw new ApiError(404, `Role "${roleKey}" not found. Available roles: ${availableRoles}`);
      }
      if (role.name === "super_admin") {
        throw new ApiError(400, "Cannot assign super_admin role");
      }
      memData.roleId = role.id;
    }

    // Department (must belong to this org).
    if (data.departmentId !== undefined) {
      if (data.departmentId) {
        const dept = await prisma.department.findFirst({ where: { id: data.departmentId, orgId } });
        if (!dept) throw new ApiError(404, "Department not found in this organization");
      }
      memData.departmentId = data.departmentId || null;
    }

    // Status (active | inactive) — scoped to their membership in THIS org, so it
    // never affects their home account or their access to other companies.
    if (data.status) memData.status = data.status;

    const updated = await prisma.membership.update({
      where: { userId_orgId: { userId, orgId } },
      data: memData,
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true } },
        role: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    return {
      id: updated.user.id,
      email: updated.user.email,
      firstName: updated.user.firstName,
      lastName: updated.user.lastName,
      phone: updated.user.phone,
      status: updated.status,
      role: updated.role,
      department: updated.department,
      linkedFromOtherOrg: true,
    };
  }

  /**
   * Update user details
   *
   * @param {string} id - Target user ID being edited
   * @param {string} orgId - Org context
   * @param {object} data - Patch payload (firstName, lastName, status, roleName, etc.)
   * @param {object} [opts]
   * @param {string} [opts.actorUserId] - ID of the user performing the update. Used
   *   to enforce two safety guards:
   *     1. An admin may not deactivate themselves (would auto-log them out).
   *     2. The last active admin/org_admin of an org may not be deactivated
   *        (would leave the org with no one who can manage users).
   */
  async updateUser(id, orgId, data, opts = {}) {
    const { actorUserId } = opts;

    const user = await prisma.user.findFirst({
      where: { id, orgId },
      include: {
        role: { select: { name: true } },
        // Also load department so the notification diff below can report the
        // OLD department name (Prisma has no cheap way to compare relation
        // fields without pre-loading them).
        department: { select: { id: true, name: true } },
      },
    });

    // Company switcher: the person is a MEMBER from another org (no User row
    // here). Their edit applies to their MEMBERSHIP in THIS org — role,
    // department and status — never to their shared identity (name/phone),
    // which is owned by their home organisation. This is why an org-scoped
    // user lookup returns null for them.
    if (!user) {
      const membership = await prisma.membership.findUnique({
        where: { userId_orgId: { userId: id, orgId } },
      });
      if (!membership) {
        throw new ApiError(404, "User not found");
      }
      return this._updateLinkedMembership(id, orgId, data);
    }

    // ── Safety guards when deactivating a user ───────────────────────────
    const isDeactivating =
      data.status === "inactive" && user.status !== "inactive";

    if (isDeactivating) {
      // Guard 1: prevent self-deactivation (admin lockout)
      if (actorUserId && actorUserId === id) {
        throw new ApiError(
          400,
          "You cannot deactivate your own account. Ask another administrator to do it for you.",
        );
      }

      // Guard 2: prevent deactivating the last active admin / org_admin
      const targetRole = user.role?.name;
      if (targetRole === "admin" || targetRole === "org_admin") {
        const activeAdminCount = await prisma.user.count({
          where: {
            orgId,
            status: "active",
            role: { name: { in: ["admin", "org_admin"] } },
          },
        });
        if (activeAdminCount <= 1) {
          throw new ApiError(
            400,
            "Cannot deactivate the last active administrator. Promote another user to administrator first.",
          );
        }
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    const updateData = {};

    if (data.firstName) updateData.firstName = data.firstName;
    if (data.lastName) updateData.lastName = data.lastName;
    if (data.phone !== undefined) updateData.phone = data.phone || null;
    if (data.status) updateData.status = data.status;
    if (data.departmentId !== undefined)
      updateData.departmentId = data.departmentId || null;

    // Name of the role the user is being changed TO (resolved below), so we can
    // guard org-admin demotions.
    let targetRoleName = null;

    // If changing role by name — case-insensitive lookup
    if (data.roleName) {
      const allOrgRoles = await prisma.role.findMany({ where: { orgId } });
      const role = allOrgRoles.find(
        (r) =>
          r.name.toLowerCase() === data.roleName.toLowerCase() ||
          r.id === data.roleName,
      );
      if (!role) {
        const availableRoles = allOrgRoles.map((r) => r.name).join(", ");
        throw new ApiError(
          404,
          `Role "${data.roleName}" not found. Available roles: ${availableRoles}`,
        );
      }
      if (role.name === "super_admin") {
        throw new ApiError(400, "Cannot assign super_admin role");
      }
      updateData.roleId = role.id;
      targetRoleName = role.name;
    }

    // If changing role by ID
    if (data.roleId) {
      const role = await prisma.role.findFirst({
        where: { id: data.roleId, orgId },
      });
      if (!role) {
        throw new ApiError(404, "Role not found in this organization");
      }
      updateData.roleId = data.roleId;
      targetRoleName = role.name;
    }

    // ── Guard: Org Admin is not assignable via edit ──────────────────────
    // No user may be PROMOTED to org_admin here (mirrors the disabled option in
    // the UI and the createUser guard). Users who are ALREADY org_admin keep the
    // role — re-saving their unchanged role is a no-op, not a promotion.
    if (targetRoleName === "org_admin" && user.role?.name !== "org_admin") {
      throw new ApiError(400, "The Org Admin role cannot be assigned to a user.");
    }

    // ── Safety guard: org-admin role change ──────────────────────────────
    // Demoting an Organisation Admin to a non-admin role can lock the whole
    // org out of every management feature (the screenshot shows exactly this —
    // an admin who switched themselves to Manager lost all admin access).
    // Block two cases:
    //   1. An admin changing their OWN role away from org_admin.
    //   2. Removing the LAST active org_admin's admin role (even by someone else).
    // Promote another user to admin first if you really need to step down.
    if (targetRoleName && user.role?.name === "org_admin" && targetRoleName !== "org_admin") {
      if (actorUserId && actorUserId === id) {
        throw new ApiError(
          400,
          "You cannot change your own administrator role. Ask another administrator to update it for you.",
        );
      }
      const activeAdminCount = await prisma.user.count({
        where: {
          orgId,
          status: "active",
          role: { name: { in: ["admin", "org_admin"] } },
        },
      });
      if (activeAdminCount <= 1) {
        throw new ApiError(
          400,
          "Cannot change the last organisation administrator's role. Promote another user to administrator first.",
        );
      }
    }

    // Validate department
    if (data.departmentId) {
      const dept = await prisma.department.findFirst({
        where: { id: data.departmentId, orgId },
      });
      if (!dept) {
        throw new ApiError(404, "Department not found in this organization");
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        status: true,
        is2faEnabled: true,
        twofaRequired: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
        role: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    // If user status changed to inactive, emit socket event for auto-logout
    if (data.status === "inactive" && user.status !== "inactive") {
      try {
        const io = getIO();
        io.to(`user:${id}`).emit("account-deactivated", {
          message: "Your account has been deactivated by an administrator.",
        });
      } catch {
        // Socket not initialized — skip
      }
    }

    // Notify by email when a user's account is suspended/reactivated: the
    // affected user, plus the org admin (best-effort — a mail failure must not
    // block the status change).
    if (data.status && data.status !== user.status &&
        (data.status === "active" || data.status === "inactive")) {
      try {
        const org = await prisma.organization.findUnique({
          where: { id: orgId },
          select: { name: true },
        });
        const orgName = org?.name || "";
        const active = data.status === "active";

        // 1) The affected user.
        await emailService.sendAccountStatusChanged({
          to: updatedUser.email,
          firstName: updatedUser.firstName,
          orgName,
          active,
          scope: "account",
        });

        // 2) The org admin — informed about this user (skip if they ARE the admin).
        const admin = await prisma.user.findFirst({
          where: { orgId, role: { name: "org_admin" } },
          select: { email: true, firstName: true },
        });
        if (admin && admin.email !== updatedUser.email) {
          const aboutUserName =
            `${updatedUser.firstName || ""} ${updatedUser.lastName || ""}`.trim() ||
            updatedUser.email;
          await emailService.sendAccountStatusChanged({
            to: admin.email,
            firstName: admin.firstName,
            orgName,
            active,
            scope: "account",
            aboutUserName,
          });
        }
      } catch {
        // Email may fail — the status change still stands.
      }
    }

    // ── Notify the user when their role changed ─────────────────────────────
    const oldRoleName = user.role?.name || null;
    const newRoleName = updatedUser.role?.name || null;
    const roleChanged = newRoleName && newRoleName !== oldRoleName;

    if (roleChanged) {
      try {
        const org = await prisma.organization.findUnique({
          where: { id: orgId },
          select: { name: true },
        });
        let changedByName = null;
        if (actorUserId) {
          const actor = await prisma.user.findUnique({
            where: { id: actorUserId },
            select: { firstName: true, lastName: true },
          });
          if (actor) {
            changedByName = [actor.firstName, actor.lastName].filter(Boolean).join(' ');
          }
        }
        await emailService.sendRoleChanged({
          to: updatedUser.email,
          firstName: updatedUser.firstName,
          lastName: updatedUser.lastName,
          orgName: org?.name || 'your organisation',
          oldRoleName,
          newRoleName,
          changedByName,
        });
      } catch (err) {
        // Email failure shouldn't break the update flow — just log it.
        console.error('[updateUser] Role-change email failed:', err.message);
      }
    }
    // ────────────────────────────────────────────────────────────────────────

    // ── In-app notification when an admin edits a user's profile ────────────
    // Emails already fire for status/role changes above, but the bell icon on
    // the target user's dashboard stayed silent — the tester screenshotted
    // Ridhima's notification panel with no "your profile was updated" entry
    // after Shreyash edited her details. Build a short human diff and post it
    // to the notifications table only when (a) someone OTHER than the target
    // made the change and (b) at least one visible field actually changed.
    try {
      const isSelfUpdate = actorUserId && actorUserId === id;
      if (!isSelfUpdate) {
        const changes = [];
        if (data.firstName && data.firstName !== user.firstName) changes.push('first name');
        if (data.lastName && data.lastName !== user.lastName) changes.push('last name');
        if (data.phone !== undefined && (data.phone || null) !== (user.phone || null)) changes.push('phone');
        if (data.status && data.status !== user.status) changes.push(`status (now ${data.status})`);
        const oldDeptId = user.department?.id || null;
        const newDeptId = updatedUser.department?.id || null;
        if (data.departmentId !== undefined && oldDeptId !== newDeptId) {
          const newDeptName = updatedUser.department?.name;
          changes.push(newDeptName ? `department (now ${newDeptName})` : 'department');
        }
        if (roleChanged) changes.push(`role (now ${newRoleName})`);

        if (changes.length) {
          let actorName = 'An administrator';
          if (actorUserId) {
            const actor = await prisma.user.findUnique({
              where: { id: actorUserId },
              select: { firstName: true, lastName: true },
            });
            if (actor) {
              const fullName = [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim();
              if (fullName) actorName = fullName;
            }
          }
          await notificationService.createNotification({
            orgId,
            userId: id,
            type: 'system',
            title: 'Your profile was updated',
            message: `${actorName} updated your ${changes.join(', ')}.`,
            link: '/profile',
          });
        }
      }
    } catch (err) {
      // A notification failure must not block the update itself — log and move on.
      console.error('[updateUser] Profile-change notification failed:', err.message);
    }
    // ────────────────────────────────────────────────────────────────────────

    return updatedUser;
  }

  /**
   * Bulk set status (activate / deactivate) for multiple users. Loops the
   * single-user updateUser so every safety guard still runs (self-deactivation,
   * last-active-admin) — failures are collected per id instead of aborting the
   * whole batch, so one protected user doesn't block the rest.
   */
  async bulkSetStatus(ids, orgId, status, opts = {}) {
    if (!['active', 'inactive'].includes(status)) {
      throw new ApiError(400, 'Status must be "active" or "inactive".');
    }
    const unique = [...new Set((ids || []).map(String))].filter(Boolean);
    if (!unique.length) throw new ApiError(400, 'No users selected.');

    const succeeded = [];
    const failed = [];
    for (const id of unique) {
      try {
        await this.updateUser(id, orgId, { status }, opts);
        succeeded.push({ id });
      } catch (e) {
        failed.push({ id, message: e.message || 'Failed' });
      }
    }
    return { succeeded, failed, total: unique.length };
  }

  /**
   * Bulk hard-delete users. Loops the single-user deleteUser (which reassigns
   * ownership + blocks deleting the org_admin) and additionally skips the actor's
   * own account. Failures are collected per id, not thrown, so protected users
   * don't abort the batch.
   */
  async bulkDeleteUsers(ids, orgId, opts = {}) {
    const { actorUserId } = opts;
    const unique = [...new Set((ids || []).map(String))].filter(Boolean);
    if (!unique.length) throw new ApiError(400, 'No users selected.');

    const succeeded = [];
    const failed = [];
    for (const id of unique) {
      if (actorUserId && id === actorUserId) {
        failed.push({ id, message: 'You cannot delete your own account.' });
        continue;
      }
      try {
        await this.deleteUser(id, orgId);
        succeeded.push({ id });
      } catch (e) {
        failed.push({ id, message: e.message || 'Failed' });
      }
    }
    return { succeeded, failed, total: unique.length };
  }

  /**
   * Hard delete a user and all related records
   */
  async deleteUser(id, orgId) {
    const user = await prisma.user.findFirst({ where: { id, orgId } });
    if (!user) {
      // Linked member (home org elsewhere): "delete" means remove them from THIS
      // org — i.e. drop their membership here — NOT hard-delete their identity or
      // data, which belongs to their home org. Without this the home-org lookup
      // above misses them and the action 404s ("User not found").
      const membership = await prisma.membership.findFirst({
        where: { userId: id, orgId, status: "active" },
      });
      if (!membership) {
        throw new ApiError(404, "User not found");
      }
      await prisma.membership.delete({ where: { id: membership.id } });
      return { message: "Member removed from this organisation." };
    }

    // Prevent deleting org_admin by checking role
    const userRole = user.roleId
      ? await prisma.role.findUnique({ where: { id: user.roleId } })
      : null;
    if (userRole?.name === "org_admin") {
      throw new ApiError(400, "Cannot delete the organization admin");
    }

    // Find the org admin to reassign ownership of folders/documents
    const orgAdmin = await prisma.user.findFirst({
      where: { orgId, role: { name: "org_admin" } },
      select: { id: true },
    });
    const reassignTo = orgAdmin?.id || id; // fallback to self (shouldn't happen)

    // Hard delete user and all related records in a transaction
    await prisma.$transaction([
      // Reassign folders created by user to org admin
      prisma.folder.updateMany({
        where: { createdBy: id },
        data: { createdBy: reassignTo },
      }),
      // Reassign documents uploaded by user to org admin
      prisma.document.updateMany({
        where: { uploadedBy: id },
        data: { uploadedBy: reassignTo },
      }),
      // Reassign document versions created by user to org admin
      prisma.documentVersion.updateMany({
        where: { createdBy: id },
        data: { createdBy: reassignTo },
      }),
      // Delete user's signatures
      prisma.userSignature.deleteMany({ where: { userId: id } }),
      // Delete signature requests sent or received by user
      prisma.signatureRequest.deleteMany({
        where: { OR: [{ requestedBy: id }, { signerUserId: id }] },
      }),
      // Delete approval steps assigned to user
      prisma.approvalStep.deleteMany({ where: { approverId: id } }),
      // Delete workflows created by user
      prisma.approvalWorkflow.deleteMany({ where: { createdBy: id } }),
      // Delete comments by user
      prisma.comment.deleteMany({ where: { userId: id } }),
      // Delete notifications for user
      prisma.notification.deleteMany({ where: { userId: id } }),
      // Nullify audit logs (keep for compliance)
      prisma.auditLog.updateMany({
        where: { userId: id },
        data: { userId: null },
      }),
      // Delete shared links created by user
      prisma.sharedLink.updateMany({
        where: { createdBy: id },
        data: { createdBy: reassignTo },
      }),
      // Delete renewal reminders for user
      prisma.renewalReminder.deleteMany({ where: { recipientId: id } }),
      // Delete renewal history by user
      prisma.renewalHistory.updateMany({
        where: { renewedBy: id },
        data: { renewedBy: reassignTo },
      }),
      // Delete the user
      prisma.user.delete({ where: { id } }),
    ]);

    return { message: "User deleted successfully" };
  }

  /**
   * Enable or disable Two-Factor Authentication for a specific user (Org Admin).
   *   enabled = true  → require this user to set up 2FA on their next login,
   *                     a per-user override of the org-wide policy.
   *   enabled = false → clear that requirement AND reset any existing 2FA setup
   *                     (lockout recovery / turning a user's 2FA off).
   * A platform (super_admin) account can't be managed here. The change applies
   * on the user's next login; their current session is left intact.
   */
  async setUserTwoFactor(id, orgId, enabled) {
    let user = await prisma.user.findFirst({
      where: { id, orgId },
      include: { role: { select: { name: true } } },
    });
    if (!user) {
      // Linked member: their two-factor authentication is managed by their HOME
      // organisation — it can't be changed from another org they're a member of.
      const linked = await prisma.membership.findFirst({ where: { userId: id, orgId, status: "active" } });
      throw new ApiError(
        linked ? 400 : 404,
        linked
          ? "This user's two-factor authentication is managed by their home organisation."
          : "User not found",
      );
    }
    if (user.role?.name === "super_admin") {
      throw new ApiError(
        400,
        "Two-factor authentication for a platform administrator cannot be managed here.",
      );
    }

    const data = enabled
      ? { twofaRequired: true }
      // Disabling clears the requirement and wipes any existing/partial 2FA
      // setup so the user is fully off and can re-enrol cleanly later.
      : {
          twofaRequired: false,
          is2faEnabled: false,
          twofaSecret: null,
          twofaPendingSecret: null,
          lastTwofaStep: null,
        };

    return prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        status: true,
        is2faEnabled: true,
        twofaRequired: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
        role: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });
  }

  /**
   * Resend credentials - generates new password and sends email
   */
  async resendCredentials(id, orgId) {
    const user = await prisma.user.findFirst({
      where: { id, orgId },
      include: { role: true },
    });
    if (!user) {
      // Linked member: their login/password belong to their home org — resetting
      // them from another org they're a member of isn't allowed.
      const linked = await prisma.membership.findFirst({ where: { userId: id, orgId, status: "active" } });
      throw new ApiError(
        linked ? 400 : 404,
        linked
          ? "This member's credentials are managed by their home organisation and can't be reset here."
          : "User not found",
      );
    }

    const org = await prisma.organization.findUnique({ where: { id: orgId } });

    // Generate new password
    const plainPassword = generatePassword(12);
    const hashedPassword = await bcrypt.hash(plainPassword, 12);

    // Update password and reset 2FA
    await prisma.user.update({
      where: { id },
      data: {
        password: hashedPassword,
        is2faEnabled: false,
        twofaSecret: null,
        twofaPendingSecret: null,
        lastTwofaStep: null,
        passwordChangedAt: new Date(),
      },
    });

    // Force logout the user since credentials have changed
    try {
      const io = getIO();
      io.to(`user:${id}`).emit("account-deactivated", {
        message:
          "Your login credentials have been reset by an administrator. Please log in again.",
      });
    } catch {
      // Socket not initialized — skip
    }

    // Send new credentials
    await emailService.sendUserCredentials({
      to: user.email,
      orgName: org.name,
      orgSlug: org.slug,
      password: plainPassword,
      firstName: user.firstName,
      lastName: user.lastName,
      roleName: user.role?.name || "employee",
    });

    return { message: "Credentials resent successfully" };
  }
}

export default new UserService();
