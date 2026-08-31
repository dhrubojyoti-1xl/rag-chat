import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';

class DepartmentService {
  /**
   * Create a new department
   */
  async createDepartment({ orgId, name, description }) {
    // Check for duplicate department name within the org — CASE-INSENSITIVE so
    // "QA Test Dept Alpha" and "qa test dept alpha" are treated as the same name.
    const existingDepartment = await prisma.department.findFirst({
      where: { orgId, name: { equals: name, mode: 'insensitive' } },
    });

    if (existingDepartment) {
      throw new ApiError(409, 'A department with this name already exists');
    }

    const department = await prisma.department.create({
      data: {
        orgId,
        name,
        description: description || null,
      },
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            folders: true,
          },
        },
      },
    });

    return department;
  }

  /**
   * Get all departments for an organization
   */
  async getAllDepartments(orgId) {
    const departments = await prisma.department.findMany({
      where: { orgId },
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            folders: true,
          },
        },
      },
    });

    return departments;
  }

  /**
   * Get a single department by ID
   */
  async getDepartmentById(id, orgId) {
    const department = await prisma.department.findFirst({
      where: { id, orgId },
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            folders: true,
          },
        },
      },
    });

    if (!department) {
      throw new ApiError(404, 'Department not found');
    }

    return department;
  }

  /**
   * Update a department (name, description)
   */
  async updateDepartment(id, orgId, data) {
    const department = await prisma.department.findFirst({
      where: { id, orgId },
    });

    if (!department) {
      throw new ApiError(404, 'Department not found');
    }

    // If changing name, check for duplicates
    if (data.name && data.name !== department.name) {
      const duplicateDepartment = await prisma.department.findFirst({
        where: {
          orgId,
          id: { not: id },
          name: { equals: data.name, mode: 'insensitive' },
        },
      });

      if (duplicateDepartment) {
        throw new ApiError(409, 'A department with this name already exists');
      }
    }

    const updateData = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;

    const updatedDepartment = await prisma.department.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            folders: true,
          },
        },
      },
    });

    return updatedDepartment;
  }

  /**
   * Delete a department (check if users, documents, or folders are using it)
   */
  async deleteDepartment(id, orgId) {
    const department = await prisma.department.findFirst({
      where: { id, orgId },
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            folders: true,
          },
        },
      },
    });

    if (!department) {
      throw new ApiError(404, 'Department not found');
    }

    if (department._count.users > 0) {
      throw new ApiError(400, 'Cannot delete department that has users assigned. Reassign users first.');
    }

    if (department._count.documents > 0) {
      throw new ApiError(400, 'Cannot delete department that has documents assigned. Reassign documents first.');
    }

    if (department._count.folders > 0) {
      throw new ApiError(400, 'Cannot delete department that has folders assigned. Reassign folders first.');
    }

    await prisma.department.delete({ where: { id } });

    return { message: 'Department deleted successfully' };
  }
}

export default new DepartmentService();
