import prisma from '../config/database.js';

/**
 * Overlay a user's ACTIVE-company membership onto their identity object.
 *
 * The company switcher keeps one User (the login) but lets it belong to several
 * organisations via Membership rows. Everything downstream reads
 * `req.user.orgId`, `req.user.role`, `req.user.departmentId`, etc. — so rather
 * than teach every controller about memberships, we resolve the active
 * membership here and return a user object whose org/role/department reflect the
 * company the person is currently in.
 *
 * @param user        user loaded WITH { role, organization, department }
 * @param activeOrgId the org the token says the user is acting in
 * @returns the same user when active === home org (zero change for the 99% who
 *          belong to one company); an overlaid copy when they've switched; or
 *          `null` when they hold no active membership for that org (no access).
 */
export async function applyActiveOrg(user, activeOrgId) {
  // No target, or already the home org → nothing to overlay. Every single-company
  // user and every legacy token (no activeOrgId) takes this path — it must stay a
  // no-op with no extra query.
  if (!activeOrgId || activeOrgId === user.orgId) return user;

  const membership = await prisma.membership.findUnique({
    where: { userId_orgId: { userId: user.id, orgId: activeOrgId } },
    include: { organization: true, role: true, department: true },
  });

  if (!membership || membership.status !== 'active') return null;

  return {
    ...user,
    orgId: activeOrgId,
    organization: membership.organization,
    roleId: membership.roleId,
    role: membership.role,
    departmentId: membership.departmentId,
    department: membership.department,
  };
}

/**
 * The companies a person can switch between — one entry per active membership,
 * home org first. Drives the header switcher and is returned on login.
 */
export async function listMemberships(userId) {
  const rows = await prisma.membership.findMany({
    where: { userId, status: 'active' },
    include: {
      organization: { select: { id: true, name: true, slug: true, isActive: true } },
      role: { select: { name: true } },
    },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });

  return rows
    .filter((r) => r.organization && r.organization.isActive)
    .map((r) => ({
      orgId: r.orgId,
      orgName: r.organization.name,
      orgSlug: r.organization.slug,
      role: r.role?.name || null,
      isDefault: r.isDefault,
    }));
}
