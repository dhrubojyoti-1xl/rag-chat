import { ROLES, DOCUMENT_VISIBILITY } from './constants.js';

/**
 * Build Prisma where clause for document visibility filtering.
 *
 * @param {Object} params
 * @param {string} params.orgId - The user's organization ID
 * @param {string} params.userId - The authenticated user's ID
 * @param {string} params.userDepartmentId - The user's departmentId (may be null)
 * @param {string} params.roleName - The user's role name
 * @returns {Object} Prisma where clause to merge into document queries
 */
export function buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }) {
  const isAdmin =
    roleName === ROLES.SUPER_ADMIN ||
    roleName === ROLES.ORG_ADMIN ||
    roleName === ROLES.HR;

  // Private documents are visible ONLY to the uploader — for every role,
  // including admins. Admins still see all non-private docs in the org.
  if (isAdmin) {
    return {
      orgId,
      OR: [
        { visibility: { not: DOCUMENT_VISIBILITY.PRIVATE } },
        { visibility: DOCUMENT_VISIBILITY.PRIVATE, uploadedBy: userId },
      ],
    };
  }

  // For manager and employee: apply visibility rules
  // They can see:
  //   1. their own uploaded documents — ALWAYS, regardless of visibility or
  //      department config (prevents a dead-end where a department-visibility
  //      doc with no department set becomes inaccessible to its own uploader)
  //   2. organization-visible documents (anyone in org) — includes null for backward compat
  //   3. department-visible documents IF they share the same departmentId
  //   4. private documents IF they are the uploader
  const orConditions = [
    { uploadedBy: userId },
    { visibility: DOCUMENT_VISIBILITY.ORGANIZATION },
    { visibility: DOCUMENT_VISIBILITY.PRIVATE, uploadedBy: userId },
  ];

  // Only add department condition if the user actually belongs to a department
  if (userDepartmentId) {
    orConditions.push({
      visibility: DOCUMENT_VISIBILITY.DEPARTMENT,
      departmentId: userDepartmentId,
    });
  }

  return {
    orgId,
    OR: orConditions,
  };
}

/**
 * Check if a user has access to a specific document based on visibility rules.
 *
 * @param {Object} document - The document object (must have visibility, uploadedBy, departmentId)
 * @param {Object} user - User context
 * @param {string} user.userId - The user's ID
 * @param {string} user.userDepartmentId - The user's departmentId
 * @param {string} user.roleName - The user's role name
 * @returns {boolean} Whether the user can access the document
 */
export function checkVisibilityAccess(document, { userId, userDepartmentId, roleName }) {
  // The uploader can ALWAYS access their own document, regardless of its
  // visibility or department configuration. This prevents a dead-end where a
  // document saved with department visibility but no department selected
  // (departmentId = null) becomes inaccessible to its own creator.
  if (userId && document.uploadedBy === userId) {
    return true;
  }

  const visibility = document.visibility || DOCUMENT_VISIBILITY.ORGANIZATION;
  const isAdmin = [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR].includes(roleName);

  // Private docs are restricted to the uploader (handled above) — nobody else,
  // not even admins.
  if (visibility === DOCUMENT_VISIBILITY.PRIVATE) {
    return false;
  }

  // For non-private visibility, admins and HR get broad access.
  if (isAdmin) {
    return true;
  }

  if (visibility === DOCUMENT_VISIBILITY.ORGANIZATION) {
    return true;
  }

  if (visibility === DOCUMENT_VISIBILITY.DEPARTMENT) {
    return !!(userDepartmentId && document.departmentId === userDepartmentId);
  }

  return false;
}

/**
 * Whether a user may EDIT (change fields / relocate) a document. This is
 * STRICTER than view access: an organisation-visible document is viewable by
 * every org member, but only its uploader — or an admin/HR — may modify it. A
 * plain manager, employee, or custom role can only edit documents they uploaded
 * themselves (they must not be able to change another user's document, e.g. its
 * department, visibility, or folder).
 *
 * @param {Object} document - must have `uploadedBy` and `visibility`
 * @param {Object} user - { userId, roleName }
 * @returns {boolean}
 */
export function canEditDocument(document, { userId, roleName } = {}) {
  // The uploader can always edit their own document.
  if (userId && document.uploadedBy === userId) return true;

  const visibility = document.visibility || DOCUMENT_VISIBILITY.ORGANIZATION;
  // A private document is owner-only — nobody else, not even admins, can edit it.
  if (visibility === DOCUMENT_VISIBILITY.PRIVATE) return false;

  // For non-private documents, only admins/HR may edit another user's document.
  return [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR].includes(roleName);
}
