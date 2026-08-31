import prisma from '../config/database.js';
import { ROLES } from './constants.js';

/**
 * Secure Folders — access resolution (Phase 1–3).
 *
 * A folder with `isRestricted = true` limits access to its creator, admins/HR,
 * and the users/roles listed in FolderAccess. Phase 3 makes this **recursive**:
 * a sub-folder inherits the restriction of its nearest restricted ANCESTOR, and
 * everything beneath a restricted folder is governed by that ancestor's access
 * list (its creator + grants). A closer restricted folder overrides a farther
 * one. Editing a document still also honours the uploader/admin rule
 * (canEditDocument) — the folder grant's `canEdit` is additive.
 */

const isFolderAdmin = (roleName) =>
  roleName === ROLES.SUPER_ADMIN ||
  roleName === ROLES.ORG_ADMIN ||
  roleName === ROLES.HR;

/**
 * Resolve a viewer's access across every folder in the org, honouring the
 * restriction inherited from the nearest restricted ancestor.
 *
 * @param {string} orgId
 * @param {{userId?: string, roleId?: string, roleName?: string}} viewer
 * @returns {Promise<{
 *   restrictedFolderIds: string[],            // folders directly marked isRestricted
 *   effectivelyRestrictedFolderIds: string[], // folders restricted by self OR an ancestor
 *   accessibleFolderIds: string[],            // effectively-restricted folders the viewer MAY see
 *   deniedFolderIds: string[],                // effectively-restricted folders the viewer may NOT see
 *   noDownloadFolderIds: string[],            // accessible ones the viewer may VIEW but not download from
 *   editFolderIds: string[],                  // accessible ones whose documents the viewer may EDIT
 *   deleteFolderIds: string[],                // accessible ones whose documents the viewer may DELETE
 * }>}
 *
 * Time-limited grants (Phase 4): a FolderAccess row whose `expiresAt` has passed
 * is treated as absent, so a viewer's access silently lapses at the deadline.
 */
export async function getFolderAccessContext(orgId, { userId, roleId, roleName } = {}) {
  const folders = await prisma.folder.findMany({
    where: { orgId },
    select: { id: true, parentId: true, createdBy: true, isRestricted: true },
  });

  const restrictedFolderIds = folders.filter((f) => f.isRestricted).map((f) => f.id);

  const empty = {
    restrictedFolderIds,
    effectivelyRestrictedFolderIds: [],
    accessibleFolderIds: [],
    deniedFolderIds: [],
    noDownloadFolderIds: [],
    editFolderIds: [],
    deleteFolderIds: [],
  };

  // No restricted folders anywhere → nothing to enforce.
  if (restrictedFolderIds.length === 0) return empty;

  const byId = new Map(folders.map((f) => [f.id, f]));

  // Nearest self-or-ancestor folder that is restricted (or null).
  const nearestRestricting = (folder) => {
    let cur = folder;
    let guard = 0;
    while (cur && guard < 500) {
      if (cur.isRestricted) return cur;
      if (!cur.parentId) return null;
      cur = byId.get(cur.parentId);
      guard += 1;
    }
    return null;
  };

  const admin = isFolderAdmin(roleName);

  // The viewer's grants on the restricted (governing) folders.
  const grantView = new Set();
  const grantDownload = new Set();
  const grantEdit = new Set();
  const grantDelete = new Set();
  if (!admin) {
    const subjectOr = [];
    if (userId) subjectOr.push({ subjectType: 'user', subjectId: userId });
    if (roleId) subjectOr.push({ subjectType: 'role', subjectId: roleId });
    if (subjectOr.length) {
      const now = new Date();
      const grants = await prisma.folderAccess.findMany({
        where: {
          folderId: { in: restrictedFolderIds },
          // Match a grant for this user/role that has NOT expired.
          AND: [
            { OR: subjectOr },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          ],
        },
      });
      for (const g of grants) {
        if (g.canView || g.canDownload || g.canEdit || g.canDelete) grantView.add(g.folderId);
        if (g.canDownload) grantDownload.add(g.folderId);
        if (g.canEdit) grantEdit.add(g.folderId);
        if (g.canDelete) grantDelete.add(g.folderId);
      }
    }
  }

  // The viewer's capabilities on a specific RESTRICTING folder R.
  const canViewR = (R) => admin || (userId && R.createdBy === userId) || grantView.has(R.id);
  const canDownloadR = (R) => admin || (userId && R.createdBy === userId) || grantDownload.has(R.id);
  const canEditR = (R) => admin || (userId && R.createdBy === userId) || grantEdit.has(R.id);
  const canDeleteR = (R) => admin || (userId && R.createdBy === userId) || grantDelete.has(R.id);

  const effectivelyRestrictedFolderIds = [];
  const accessibleFolderIds = [];
  const deniedFolderIds = [];
  const noDownloadFolderIds = [];
  const editFolderIds = [];
  const deleteFolderIds = [];

  for (const f of folders) {
    const R = nearestRestricting(f);
    if (!R) continue; // not restricted by self or any ancestor
    effectivelyRestrictedFolderIds.push(f.id);
    if (canViewR(R)) {
      accessibleFolderIds.push(f.id);
      if (!canDownloadR(R)) noDownloadFolderIds.push(f.id);
      if (canEditR(R)) editFolderIds.push(f.id);
      if (canDeleteR(R)) deleteFolderIds.push(f.id);
    } else {
      deniedFolderIds.push(f.id);
    }
  }

  return {
    restrictedFolderIds,
    effectivelyRestrictedFolderIds,
    accessibleFolderIds,
    deniedFolderIds,
    noDownloadFolderIds,
    editFolderIds,
    deleteFolderIds,
  };
}
