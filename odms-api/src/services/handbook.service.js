import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';

// "Not in the handbook" — section unset, absent (MongoDB isSet gotcha), or blank.
const NOT_IN_HANDBOOK = {
  OR: [
    { handbookSection: null },
    { handbookSection: { isSet: false } },
    { handbookSection: '' },
  ],
};

// Only PUBLISHED policies belong in the handbook (legacy null/absent status is
// treated as published, matching listPolicies).
const PUBLISHED = { OR: [{ status: 'published' }, { status: null }, { status: { isSet: false } }] };

// A handbook item applies to a viewer if it's org-wide (no departmentIds) or
// targeted to their department.
const departmentFilter = (departmentId) =>
  departmentId
    ? { OR: [{ departmentIds: { isEmpty: true } }, { departmentIds: { has: departmentId } }] }
    : { departmentIds: { isEmpty: true } };

const isStale = (policyUpdatedAt, acknowledgedVersion) =>
  new Date(policyUpdatedAt).getTime() > new Date(acknowledgedVersion).getTime();

/**
 * Employee view: the handbook items visible to this viewer, grouped by section,
 * each annotated with the viewer's acknowledgement status. Managers see all
 * handbook items regardless of department targeting.
 */
export const getHandbook = async (orgId, viewer = {}) => {
  const where = {
    orgId,
    NOT: NOT_IN_HANDBOOK,
    ...(viewer.canManage ? {} : { AND: [PUBLISHED, departmentFilter(viewer.departmentId)] }),
  };

  const policies = await prisma.orgPolicy.findMany({
    where,
    orderBy: [{ handbookSection: 'asc' }, { handbookOrder: 'asc' }, { name: 'asc' }],
  });

  const acks = viewer.userId && policies.length
    ? await prisma.handbookAcknowledgement.findMany({
        where: { orgId, userId: viewer.userId, policyId: { in: policies.map((p) => p.id) } },
      })
    : [];
  const ackByPolicy = new Map(acks.map((a) => [a.policyId, a]));

  const items = policies.map((p) => {
    const ack = ackByPolicy.get(p.id);
    const stale = ack ? isStale(p.updatedAt, ack.acknowledgedVersion) : false;
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      category: p.category,
      section: p.handbookSection,
      order: p.handbookOrder ?? 0,
      templateSource: p.templateSource,
      fileName: p.fileName,
      fileType: p.fileType,
      updatedAt: p.updatedAt,
      acknowledged: !!ack && !stale,
      needsReacknowledge: stale,
      acknowledgedAt: ack?.acknowledgedAt || null,
    };
  });

  // Group into sections, preserving the ordered appearance.
  const order = [];
  const bySection = new Map();
  for (const it of items) {
    if (!bySection.has(it.section)) { bySection.set(it.section, []); order.push(it.section); }
    bySection.get(it.section).push(it);
  }
  const sections = order.map((title) => ({ title, items: bySection.get(title) }));

  const total = items.length;
  const acknowledged = items.filter((i) => i.acknowledged).length;
  return { sections, summary: { total, acknowledged, pending: total - acknowledged } };
};

/**
 * Record (or refresh) an employee's acknowledgement of one handbook item. Stores
 * the policy's current updatedAt so a later change flags it stale.
 */
export const acknowledge = async (orgId, userId, policyId) => {
  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy || !policy.handbookSection) throw new ApiError(404, 'Handbook item not found.');
  const acknowledgedVersion = policy.updatedAt;
  await prisma.handbookAcknowledgement.upsert({
    where: { userId_policyId: { userId, policyId } },
    create: { orgId, userId, policyId, acknowledgedVersion, acknowledgedAt: new Date() },
    update: { acknowledgedVersion, acknowledgedAt: new Date() },
  });
  return { acknowledged: true };
};

/**
 * HR/admin: place a policy into the handbook under a section (with an optional
 * order), or remove it (blank section). Only published policies show to
 * employees, but placement can be set at any status.
 */
export const setPlacement = async (orgId, policyId, { section, order } = {}) => {
  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  const cleanSection = section && String(section).trim() ? String(section).trim() : null;
  return prisma.orgPolicy.update({
    where: { id: policyId },
    data: {
      handbookSection: cleanSection,
      handbookOrder: cleanSection ? (Number.isFinite(Number(order)) ? Number(order) : 0) : null,
    },
  });
};

/**
 * HR/admin compliance report. For every active org member, counts how many of
 * the handbook items that APPLY to them (org-wide + their department) they've
 * acknowledged with a still-current version.
 */
export const getComplianceReport = async (orgId) => {
  const policies = await prisma.orgPolicy.findMany({
    where: { orgId, NOT: NOT_IN_HANDBOOK, ...PUBLISHED },
    orderBy: [{ handbookSection: 'asc' }, { handbookOrder: 'asc' }],
    select: { id: true, name: true, handbookSection: true, departmentIds: true, updatedAt: true },
  });
  const policyIds = policies.map((p) => p.id);
  const updatedAtById = new Map(policies.map((p) => [p.id, new Date(p.updatedAt).getTime()]));

  const users = await prisma.user.findMany({
    where: { orgId, status: 'active' },
    select: {
      id: true, firstName: true, lastName: true, email: true, departmentId: true,
      department: { select: { name: true } }, role: { select: { name: true } },
    },
  });

  const acks = policyIds.length
    ? await prisma.handbookAcknowledgement.findMany({ where: { orgId, policyId: { in: policyIds } } })
    : [];
  // userId → Set of policyIds acknowledged with a CURRENT version.
  const freshAckByUser = new Map();
  for (const a of acks) {
    const fresh = new Date(a.acknowledgedVersion).getTime() >= (updatedAtById.get(a.policyId) || 0);
    if (!fresh) continue;
    if (!freshAckByUser.has(a.userId)) freshAckByUser.set(a.userId, new Set());
    freshAckByUser.get(a.userId).add(a.policyId);
  }

  // Which policies apply to a given department (org-wide + that department).
  const appliesTo = (deptId) =>
    policies.filter((p) => !p.departmentIds?.length || (deptId && p.departmentIds.includes(deptId)));

  const rows = users.map((u) => {
    const applicable = appliesTo(u.departmentId);
    const done = applicable.filter((p) => freshAckByUser.get(u.id)?.has(p.id)).length;
    const applicableCount = applicable.length;
    return {
      userId: u.id,
      name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
      email: u.email,
      department: u.department?.name || null,
      role: u.role?.name || null,
      acknowledged: done,
      total: applicableCount,
      complete: applicableCount > 0 && done >= applicableCount,
    };
  });

  return {
    items: policies.map((p) => ({ id: p.id, name: p.name, section: p.handbookSection })),
    rows,
    summary: {
      employees: rows.length,
      fullyAcknowledged: rows.filter((r) => r.complete).length,
      items: policies.length,
    },
  };
};

export default { getHandbook, acknowledge, setPlacement, getComplianceReport };
