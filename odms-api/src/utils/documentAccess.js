import prisma from '../config/database.js';
import { ROLES } from './constants.js';
import { getFolderAccessContext } from './folderAccess.js';

/**
 * Secure Documents (Phase 2) — effective access resolution.
 *
 * A document's access is resolved in this precedence:
 *   1. Admins (Super/Org/HR) → full access to everything.
 *   2. document.isRestricted === true → governed SOLELY by the document's own
 *      DocumentAccess list (plus its uploader). The folder's list is ignored
 *      (a per-document override).
 *   3. else, if the document is in a restricted folder → governed by the
 *      folder's access list (Phase 1 behaviour), now including an edit grant.
 *   4. else → unrestricted: normal visibility (handled by the caller) applies;
 *      editing follows the existing uploader/admin rule.
 *
 * `canEditGrant` / `canDeleteGrant` are the ACL-granted edit / delete capabilities
 * ONLY — callers OR them with the existing uploader/admin rule (canEditDocument).
 *
 * Time-limited grants (Phase 4): any DocumentAccess / FolderAccess row whose
 * `expiresAt` has passed is treated as absent, so access lapses at the deadline.
 */

const isAdmin = (roleName) =>
  roleName === ROLES.SUPER_ADMIN ||
  roleName === ROLES.ORG_ADMIN ||
  roleName === ROLES.HR;

const subjectFilter = ({ userId, roleId }) => {
  const or = [];
  if (userId) or.push({ subjectType: 'user', subjectId: userId });
  if (roleId) or.push({ subjectType: 'role', subjectId: roleId });
  return or;
};

// Wrap a subject OR-filter so it also excludes grants that have expired.
const activeGrantWhere = (subjectOr) => ({
  AND: [
    { OR: subjectOr },
    { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
  ],
});

/**
 * The set of restricted-document ids (from the given candidates) this viewer
 * may at least VIEW, based on their DocumentAccess grants.
 */
async function viewableRestrictedDocIds(docIds, viewer) {
  const or = subjectFilter(viewer);
  if (!or.length || !docIds.length) return new Set();
  const grants = await prisma.documentAccess.findMany({
    where: { documentId: { in: docIds }, ...activeGrantWhere(or) },
    select: { documentId: true, canView: true, canDownload: true, canEdit: true, canDelete: true },
  });
  const set = new Set();
  for (const g of grants) {
    if (g.canView || g.canDownload || g.canEdit || g.canDelete) set.add(g.documentId);
  }
  return set;
}

/**
 * Batched list filter: document ids this viewer must NOT see. Add as
 * `where.id = { notIn: [...] }` to any document list query.
 */
export async function getForbiddenDocumentIds(orgId, viewer = {}) {
  const { userId, roleId, roleName } = viewer;
  if (isAdmin(roleName)) return [];

  const forbidden = new Set();

  // (1) Folder-governed denials — documents in restricted folders the viewer
  //     can't access, EXCEPT ones that carry their own restriction (those are
  //     resolved by their own list below, since the document overrides the folder).
  const { deniedFolderIds } = await getFolderAccessContext(orgId, { userId, roleId, roleName });
  if (deniedFolderIds.length) {
    const folderDenied = await prisma.document.findMany({
      where: { orgId, folderId: { in: deniedFolderIds }, isRestricted: { not: true } },
      select: { id: true },
    });
    folderDenied.forEach((d) => forbidden.add(d.id));
  }

  // (2) Document-level restrictions — visible only to the uploader and grantees.
  const restrictedDocs = await prisma.document.findMany({
    where: { orgId, isRestricted: true },
    select: { id: true, uploadedBy: true },
  });
  if (restrictedDocs.length) {
    const viewable = await viewableRestrictedDocIds(
      restrictedDocs.map((d) => d.id),
      { userId, roleId },
    );
    for (const d of restrictedDocs) {
      if (userId && d.uploadedBy === userId) continue; // uploader keeps access
      if (viewable.has(d.id)) continue;
      forbidden.add(d.id);
    }
  }

  return [...forbidden];
}

/**
 * Point resolution for one already-fetched document.
 * @returns {Promise<{canView:boolean, canDownload:boolean, canEditGrant:boolean, canDeleteGrant:boolean, restricted:boolean}>}
 */
export async function resolveDocumentAccess(orgId, document, viewer = {}) {
  const { userId, roleId, roleName } = viewer;

  if (isAdmin(roleName)) {
    return { canView: true, canDownload: true, canEditGrant: true, canDeleteGrant: true, restricted: false };
  }

  // (2) Document-level restriction overrides the folder entirely.
  if (document.isRestricted) {
    if (userId && document.uploadedBy === userId) {
      return { canView: true, canDownload: true, canEditGrant: true, canDeleteGrant: true, restricted: true };
    }
    const or = subjectFilter({ userId, roleId });
    const grants = or.length
      ? await prisma.documentAccess.findMany({ where: { documentId: document.id, ...activeGrantWhere(or) } })
      : [];
    let canView = false;
    let canDownload = false;
    let canEditGrant = false;
    let canDeleteGrant = false;
    for (const g of grants) {
      if (g.canView || g.canDownload || g.canEdit || g.canDelete) canView = true;
      if (g.canDownload) canDownload = true;
      if (g.canEdit) canEditGrant = true;
      if (g.canDelete) canDeleteGrant = true;
    }
    return { canView, canDownload, canEditGrant, canDeleteGrant, restricted: true };
  }

  // (3) Folder-governed (only meaningful when the document sits in a folder).
  //     Restriction is inherited from the nearest restricted ancestor (Phase 3),
  //     so a document in a sub-folder of a restricted folder is covered too.
  if (document.folderId) {
    const { deniedFolderIds, noDownloadFolderIds, editFolderIds, deleteFolderIds, effectivelyRestrictedFolderIds } =
      await getFolderAccessContext(orgId, { userId, roleId, roleName });
    if (deniedFolderIds.includes(document.folderId)) {
      return { canView: false, canDownload: false, canEditGrant: false, canDeleteGrant: false, restricted: true };
    }
    const restricted = effectivelyRestrictedFolderIds.includes(document.folderId);
    return {
      canView: true,
      canDownload: !noDownloadFolderIds.includes(document.folderId),
      canEditGrant: editFolderIds.includes(document.folderId),
      canDeleteGrant: deleteFolderIds.includes(document.folderId),
      restricted,
    };
  }

  // (4) Not restricted anywhere.
  return { canView: true, canDownload: true, canEditGrant: false, canDeleteGrant: false, restricted: false };
}
