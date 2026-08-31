import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';

class RoleService {
  async createRole({ orgId, name, permissions }) {
    const existing = await prisma.role.findFirst({ where: { name, orgId } });
    if (existing) {
      throw new ApiError(409, 'A role with this name already exists');
    }

    const role = await prisma.role.create({
      data: {
        orgId,
        name,
        permissions: permissions || [],
        isDefault: false,
        isSystem: false,
      },
      include: { _count: { select: { users: true } } },
    });

    return role;
  }

  async getAllRoles(orgId) {
    const roles = await prisma.role.findMany({
      where: { orgId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { users: true } } },
    });
    return roles;
  }

  async getRoleById(id, orgId) {
    const role = await prisma.role.findFirst({
      where: { id, orgId },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new ApiError(404, 'Role not found');
    return role;
  }

  async updateRole(id, orgId, data) {
    const role = await prisma.role.findFirst({ where: { id, orgId } });
    if (!role) throw new ApiError(404, 'Role not found');

    // System roles CAN be edited (permissions), but their NAME is locked — the
    // name (e.g. "org_admin", "employee") is referenced by role-based logic
    // across the app, so renaming would break access control. Ignore any name
    // change on a system role and keep its original name.
    if (role.isSystem) {
      data.name = role.name;
    }

    if (data.name && data.name !== role.name) {
      const duplicate = await prisma.role.findFirst({
        where: { name: data.name, orgId, id: { not: id } },
      });
      if (duplicate) throw new ApiError(409, 'A role with this name already exists');
    }

    const updateData = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.permissions !== undefined) updateData.permissions = data.permissions;

    const updated = await prisma.role.update({
      where: { id },
      data: updateData,
      include: { _count: { select: { users: true } } },
    });

    return updated;
  }

  async deleteRole(id, orgId) {
    const role = await prisma.role.findFirst({
      where: { id, orgId },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new ApiError(404, 'Role not found');
    if (role.isSystem) throw new ApiError(400, 'Cannot delete system roles');
    if (role._count.users > 0) {
      throw new ApiError(400, 'Cannot delete role with assigned users. Reassign users first.');
    }

    await prisma.role.delete({ where: { id } });
    return { message: 'Role deleted successfully' };
  }
}

export default new RoleService();
