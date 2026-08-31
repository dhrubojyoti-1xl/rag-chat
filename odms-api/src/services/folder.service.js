import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { ROLES } from '../utils/constants.js';
import { buildVisibilityFilter } from '../utils/visibilityFilter.js';
import { getFolderAccessContext } from '../utils/folderAccess.js';

/**
 * Whether a user may modify (edit) or remove (delete) a folder.
 *  • The CREATOR can always manage a folder they created — owner parity with
 *    document management (you can manage what you made). This is what fixes the
 *    reported issue: an employee could create a folder but not edit/delete it.
 *  • Org / Super admins manage every folder in the org.
 *  • Any other role may manage a folder only when their role was explicitly
 *    granted the matching folder permission (folders:update for edit,
 *    folders:delete for delete) — so those separate permissions stay meaningful
 *    and can be granted per-role under Administration → Roles.
 *
 * @param {'update'|'delete'} action
 */
function canManageFolder(folder, { userId, roleName, permissions = [] } = {}, action = 'update') {
  if (userId && folder.createdBy === userId) return true;
  if (roleName === ROLES.SUPER_ADMIN || roleName === ROLES.ORG_ADMIN) return true;
  const requiredPerm = action === 'delete' ? 'folders:delete' : 'folders:update';
  return Array.isArray(permissions) && permissions.includes(requiredPerm);
}

class FolderService {
  /**
   * Create a new folder
   */
  async createFolder({ orgId, name, parentId, departmentId, createdBy }) {
    const trimmedName = (name || '').trim();
    if (!trimmedName) {
      throw new ApiError(400, 'Folder name is required.');
    }

    // If parentId provided, verify parent folder exists and belongs to same org
    let parentFolder = null;
    if (parentId) {
      parentFolder = await prisma.folder.findFirst({
        where: { id: parentId, orgId },
      });
      if (!parentFolder) {
        throw new ApiError(404, 'Parent folder not found');
      }
      // A subfolder cannot share its immediate parent's name (case-insensitive).
      if (parentFolder.name.trim().toLowerCase() === trimmedName.toLowerCase()) {
        throw new ApiError(409, 'A subfolder cannot have the same name as its parent folder.');
      }
    }

    // If departmentId provided, verify department exists and belongs to same org
    if (departmentId) {
      const department = await prisma.department.findFirst({
        where: { id: departmentId, orgId },
      });
      if (!department) {
        throw new ApiError(404, 'Department not found');
      }
    }

    // Check for duplicate folder name at the same level (same parent) —
    // case-insensitive so "Demo"/"demo"/"DEMO" are treated as the same name.
    const existingFolder = await prisma.folder.findFirst({
      where: {
        orgId,
        parentId: parentId || null,
        name: { equals: trimmedName, mode: 'insensitive' },
      },
    });

    if (existingFolder) {
      throw new ApiError(409, 'A folder with this name already exists in this location.');
    }

    const folder = await prisma.folder.create({
      data: {
        orgId,
        name: trimmedName,
        parentId: parentId || null,
        departmentId: departmentId || null,
        createdBy,
      },
      include: {
        department: true,
        creator: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        parent: {
          select: { id: true, name: true },
        },
      },
    });

    return folder;
  }

  /**
   * Get all folders for an organization
   * If parentId is provided, get children of that folder
   * If parentId is 'root', get only root-level folders
   * If no parentId, get ALL folders (for building tree)
   */
  async getAllFolders(orgId, parentId, viewer = {}) {
    const { userId, departmentId: userDepartmentId, roleName, roleId } = viewer;
    const isAdmin =
      roleName === ROLES.SUPER_ADMIN ||
      roleName === ROLES.ORG_ADMIN ||
      roleName === ROLES.HR;

    // Secure Folders (Phase 3): restriction is inherited from the nearest
    // restricted ancestor. `effectivelyRestrictedSet` = folders restricted by
    // self OR an ancestor; `accessibleSet` = the subset this viewer may see.
    const { effectivelyRestrictedFolderIds, accessibleFolderIds } = await getFolderAccessContext(orgId, {
      userId,
      roleId,
      roleName,
    });
    const effectivelyRestrictedSet = new Set(effectivelyRestrictedFolderIds);
    const accessibleSet = new Set(accessibleFolderIds);

    // Fetch the org's full folder set. We need every folder to resolve each
    // one's effective department via its ancestry BEFORE scoping — sub-folders
    // carry no departmentId of their own, so a naive per-row filter would leak
    // other departments' sub-folders. parentId (root/children) is applied after.
    const allFolders = await prisma.folder.findMany({
      where: { orgId },
      orderBy: { name: 'asc' },
      include: {
        department: { select: { id: true, name: true } },
        creator: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { children: true, documents: true } },
      },
    });

    let accessible = allFolders;
    if (!isAdmin) {
      const byId = new Map(allFolders.map((f) => [f.id, f]));
      // A folder's "effective department" is its own departmentId, or the
      // nearest ancestor that has one (sub-folders inherit their tree's dept).
      const effectiveDept = (folder) => {
        let cur = folder;
        let guard = 0;
        while (cur && guard < 100) {
          if (cur.departmentId) return cur.departmentId;
          if (!cur.parentId) return null;
          cur = byId.get(cur.parentId);
          guard += 1;
        }
        return null;
      };
      // Non-admins see: folders they created, org-level trees (no department
      // anywhere up the tree), and their own department's tree — nothing from
      // other departments (bug 0013648).
      accessible = allFolders.filter((f) => {
        // A folder under an effective restriction (its own or inherited from a
        // restricted ancestor) is governed ONLY by the governing folder's access
        // list — the sub-folder's own creator and department scoping do NOT
        // override the ancestor's restriction.
        if (effectivelyRestrictedSet.has(f.id)) return accessibleSet.has(f.id);
        if (userId && f.createdBy === userId) return true;
        const dept = effectiveDept(f);
        return dept === null || (!!userDepartmentId && dept === userDepartmentId);
      });
    }

    // Attach per-folder VISIBLE document counts. The raw _count.documents from
    // Prisma includes docs the viewer can't actually see (other users' private
    // docs, other-department docs for a non-admin), so the folder card would
    // display "3 docs" while the document list only showed 2 — the exact
    // mismatch the tester screenshotted. Compute the count once via groupBy
    // using the SAME visibility filter the document list uses, then expose it
    // as `visibleDocumentCount`. The raw _count.documents is kept intact so
    // the "delete only when empty" guard on the frontend still reflects the
    // true underlying state (otherwise an admin could see 0, try to delete,
    // and get a confusing "folder not empty" error from the backend).
    if (accessible.length) {
      const folderIds = accessible.map((f) => f.id);
      const visFilter = buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName });
      const grouped = await prisma.document.groupBy({
        by: ['folderId'],
        where: { ...visFilter, folderId: { in: folderIds } },
        _count: { _all: true },
      });
      const byFolder = new Map(grouped.map((g) => [g.folderId, g._count._all]));
      accessible = accessible.map((f) => ({
        ...f,
        visibleDocumentCount: byFolder.get(f.id) || 0,
        // True when this folder isn't directly restricted but sits under a
        // restricted ancestor — lets the UI show an "inherited" lock badge.
        inheritsRestriction: effectivelyRestrictedSet.has(f.id) && !f.isRestricted,
      }));
    }

    if (parentId === 'root') return accessible.filter((f) => !f.parentId);
    if (parentId) return accessible.filter((f) => f.parentId === parentId);
    return accessible;
  }

  /**
   * Get a single folder by ID with children and document count
   */
  async getFolderById(id, orgId, viewer = {}) {
    const folder = await prisma.folder.findFirst({
      where: { id, orgId },
      include: {
        department: {
          select: { id: true, name: true },
        },
        creator: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        parent: {
          select: { id: true, name: true },
        },
        children: {
          orderBy: { name: 'asc' },
          include: {
            _count: {
              select: {
                children: true,
                documents: true,
              },
            },
          },
        },
        _count: {
          select: {
            children: true,
            documents: true,
          },
        },
      },
    });

    if (!folder) {
      throw new ApiError(404, 'Folder not found');
    }

    // Secure Folders (Phase 3): don't leak a restricted folder's details to a
    // viewer who can't access it (own or inherited restriction). Return 404
    // rather than 403 so a hidden folder's existence isn't confirmed.
    const { userId, roleName } = viewer;
    if (userId && roleName) {
      const { deniedFolderIds } = await getFolderAccessContext(orgId, viewer);
      if (deniedFolderIds.includes(id)) {
        throw new ApiError(404, 'Folder not found');
      }
    }

    return folder;
  }

  /**
   * Update folder (name, parentId, departmentId)
   */
  async updateFolder(id, orgId, data, userContext = {}) {
    const folder = await prisma.folder.findFirst({
      where: { id, orgId },
    });

    if (!folder) {
      throw new ApiError(404, 'Folder not found');
    }

    // Authorisation: the folder's creator, an org/super admin, or a role granted
    // folders:update may edit it. Fixes the reported issue where an employee
    // could create a folder but not edit the folder they had created.
    const { userId, roleName, permissions } = userContext;
    if (userId && roleName && !canManageFolder(folder, { userId, roleName, permissions }, 'update')) {
      throw new ApiError(403, 'You do not have permission to edit this folder.');
    }

    // If changing parentId, verify the new parent exists and belongs to same org
    if (data.parentId !== undefined) {
      if (data.parentId) {
        // Cannot move a folder into itself
        if (data.parentId === id) {
          throw new ApiError(400, 'Cannot move a folder into itself');
        }

        const parentFolder = await prisma.folder.findFirst({
          where: { id: data.parentId, orgId },
        });
        if (!parentFolder) {
          throw new ApiError(404, 'Parent folder not found');
        }
      }
    }

    // If changing departmentId, verify the department exists
    if (data.departmentId !== undefined && data.departmentId) {
      const department = await prisma.department.findFirst({
        where: { id: data.departmentId, orgId },
      });
      if (!department) {
        throw new ApiError(404, 'Department not found');
      }
    }

    // Check for duplicate name at the target level
    const targetParentId = data.parentId !== undefined ? data.parentId : folder.parentId;
    const targetName = ((data.name !== undefined ? data.name : folder.name) || '').trim();
    if (!targetName) {
      throw new ApiError(400, 'Folder name is required.');
    }

    // A folder cannot share its immediate parent's name (case-insensitive).
    if (targetParentId) {
      const targetParent = await prisma.folder.findFirst({
        where: { id: targetParentId, orgId },
        select: { name: true },
      });
      if (targetParent && targetParent.name.trim().toLowerCase() === targetName.toLowerCase()) {
        throw new ApiError(409, 'A subfolder cannot have the same name as its parent folder.');
      }
    }

    const duplicateFolder = await prisma.folder.findFirst({
      where: {
        orgId,
        parentId: targetParentId || null,
        name: { equals: targetName, mode: 'insensitive' },
        id: { not: id },
      },
    });

    if (duplicateFolder) {
      throw new ApiError(409, 'A folder with this name already exists in this location.');
    }

    const updateData = {};
    if (data.name !== undefined) updateData.name = targetName;
    if (data.parentId !== undefined) updateData.parentId = data.parentId || null;
    if (data.departmentId !== undefined) updateData.departmentId = data.departmentId || null;

    const updatedFolder = await prisma.folder.update({
      where: { id },
      data: updateData,
      include: {
        department: {
          select: { id: true, name: true },
        },
        creator: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        parent: {
          select: { id: true, name: true },
        },
      },
    });

    return updatedFolder;
  }

  /**
   * Delete a folder (must be empty - no children or documents)
   */
  async deleteFolder(id, orgId, userContext = {}) {
    const folder = await prisma.folder.findFirst({
      where: { id, orgId },
      include: {
        _count: {
          select: {
            children: true,
            documents: true,
          },
        },
      },
    });

    if (!folder) {
      throw new ApiError(404, 'Folder not found');
    }

    // Authorisation: the folder's creator, an org/super admin, or a role granted
    // folders:delete may delete it (owner parity with document deletion).
    const { userId, roleName, permissions } = userContext;
    if (userId && roleName && !canManageFolder(folder, { userId, roleName, permissions }, 'delete')) {
      throw new ApiError(403, 'You do not have permission to delete this folder.');
    }

    if (folder._count.children > 0) {
      throw new ApiError(400, 'Cannot delete folder that contains sub-folders. Move or delete sub-folders first.');
    }

    if (folder._count.documents > 0) {
      throw new ApiError(400, 'Cannot delete folder that contains documents. Move or delete documents first.');
    }

    // Clean up any Secure-Folder access grants tied to this folder.
    await prisma.folderAccess.deleteMany({ where: { folderId: id } });

    await prisma.folder.delete({ where: { id } });

    return { message: 'Folder deleted successfully' };
  }

  // ─── Secure Folders (Phase 1): per-folder access lists ──────────────────────

  /**
   * Read a folder's restriction state + its access grants, with each subject
   * resolved to a display name (user full name/email, or role name).
   */
  async getFolderAccess(id, orgId) {
    const folder = await prisma.folder.findFirst({
      where: { id, orgId },
      select: { id: true, name: true, isRestricted: true, createdBy: true },
    });
    if (!folder) throw new ApiError(404, 'Folder not found');

    const rows = await prisma.folderAccess.findMany({
      where: { folderId: id },
      orderBy: { createdAt: 'asc' },
    });

    // Resolve subject labels in two batched queries (users + roles).
    const userIds = rows.filter((r) => r.subjectType === 'user').map((r) => r.subjectId);
    const roleIds = rows.filter((r) => r.subjectType === 'role').map((r) => r.subjectId);
    const [users, roles] = await Promise.all([
      userIds.length
        ? prisma.user.findMany({
            where: { id: { in: userIds }, orgId },
            select: { id: true, firstName: true, lastName: true, email: true },
          })
        : [],
      roleIds.length
        ? prisma.role.findMany({ where: { id: { in: roleIds }, orgId }, select: { id: true, name: true } })
        : [],
    ]);
    const userById = new Map(users.map((u) => [u.id, u]));
    const roleById = new Map(roles.map((r) => [r.id, r]));

    const entries = rows.map((r) => {
      const label =
        r.subjectType === 'user'
          ? (() => {
              const u = userById.get(r.subjectId);
              return u ? `${u.firstName} ${u.lastName || ''}`.trim() || u.email : 'Unknown user';
            })()
          : roleById.get(r.subjectId)?.name || 'Unknown role';
      return {
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        label,
        canView: r.canView,
        canDownload: r.canDownload,
        canEdit: r.canEdit,
        canDelete: r.canDelete,
        expiresAt: r.expiresAt,
      };
    });

    return { isRestricted: !!folder.isRestricted, entries };
  }

  /**
   * Replace a folder's restriction state + access list in one call.
   * Authorised by canManageFolder (creator, org/super admin, or folders:update).
   *
   * @param {{ isRestricted?: boolean, entries?: Array }} payload
   */
  async setFolderAccess(id, orgId, payload = {}, userContext = {}) {
    const folder = await prisma.folder.findFirst({ where: { id, orgId } });
    if (!folder) throw new ApiError(404, 'Folder not found');

    const { userId, roleName, permissions } = userContext;
    if (userId && roleName && !canManageFolder(folder, { userId, roleName, permissions }, 'update')) {
      throw new ApiError(403, 'You do not have permission to manage access for this folder.');
    }

    const isRestricted = !!payload.isRestricted;
    const rawEntries = Array.isArray(payload.entries) ? payload.entries : [];

    // Parse an optional access deadline: valid date → Date; anything else → null
    // (a permanent grant). The frontend sends a concrete instant.
    const parseExpiry = (v) => {
      if (!v) return null;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d;
    };

    // Normalise + validate entries. Keep only well-formed rows, de-dupe by
    // subject, and (below) drop any that don't belong to this org.
    const seen = new Set();
    const normalised = [];
    for (const e of rawEntries) {
      const subjectType = e?.subjectType === 'role' ? 'role' : 'user';
      const subjectId = typeof e?.subjectId === 'string' ? e.subjectId : null;
      if (!subjectId) continue;
      const key = `${subjectType}:${subjectId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // download/edit/delete imply view; a row with nothing enabled is meaningless.
      const canDownload = !!e?.canDownload;
      const canEdit = !!e?.canEdit;
      const canDelete = !!e?.canDelete;
      const canView = e?.canView === undefined ? true : !!e.canView || canDownload || canEdit || canDelete;
      if (!canView && !canDownload && !canEdit && !canDelete) continue;
      normalised.push({ subjectType, subjectId, canView: true, canDownload, canEdit, canDelete, expiresAt: parseExpiry(e?.expiresAt) });
    }

    // Verify every subject actually belongs to this org (block cross-org grants).
    const wantUserIds = normalised.filter((e) => e.subjectType === 'user').map((e) => e.subjectId);
    const wantRoleIds = normalised.filter((e) => e.subjectType === 'role').map((e) => e.subjectId);
    const [validUsers, validRoles] = await Promise.all([
      wantUserIds.length
        ? prisma.user.findMany({ where: { id: { in: wantUserIds }, orgId }, select: { id: true } })
        : [],
      wantRoleIds.length
        ? prisma.role.findMany({ where: { id: { in: wantRoleIds }, orgId }, select: { id: true } })
        : [],
    ]);
    const validUserIds = new Set(validUsers.map((u) => u.id));
    const validRoleIds = new Set(validRoles.map((r) => r.id));
    const finalEntries = normalised.filter((e) =>
      e.subjectType === 'user' ? validUserIds.has(e.subjectId) : validRoleIds.has(e.subjectId),
    );

    // Replace the whole access list atomically, and set the restriction flag.
    await prisma.$transaction([
      prisma.folderAccess.deleteMany({ where: { folderId: id } }),
      ...(finalEntries.length
        ? [
            prisma.folderAccess.createMany({
              data: finalEntries.map((e) => ({
                orgId,
                folderId: id,
                subjectType: e.subjectType,
                subjectId: e.subjectId,
                canView: e.canView,
                canDownload: e.canDownload,
                canEdit: e.canEdit,
                canDelete: e.canDelete,
                expiresAt: e.expiresAt,
              })),
            }),
          ]
        : []),
      prisma.folder.update({ where: { id }, data: { isRestricted } }),
    ]);

    return this.getFolderAccess(id, orgId);
  }
}

export default new FolderService();
