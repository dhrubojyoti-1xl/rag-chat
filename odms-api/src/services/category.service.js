import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';

// Default policy-library categories, seeded per org on first access so the
// policy category picker is never empty (admins can still add/rename/delete).
const DEFAULT_POLICY_CATEGORIES = [
  'HR', 'Finance', 'IT & Security', 'Legal & Compliance',
  'Health & Safety', 'Operations', 'General',
];

// Normalise scope to 'document' | 'policy' (legacy null → 'document').
const normScope = (scope) => (scope === 'policy' ? 'policy' : 'document');
// Prisma `where` fragment matching a given scope (document also matches legacy null).
const scopeWhere = (scope) => (normScope(scope) === 'policy' ? 'policy' : { not: 'policy' });

class CategoryService {
  /**
   * Create a new category
   */
  async createCategory({ orgId, name, description, parentId, scope }) {
    const catScope = normScope(scope);
    // If parentId provided, verify parent category exists and belongs to same org
    if (parentId) {
      const parentCategory = await prisma.category.findFirst({
        where: { id: parentId, orgId },
      });
      if (!parentCategory) {
        throw new ApiError(404, 'Parent category not found');
      }
    }

    // Check for duplicate name at the same level WITHIN THE SAME SCOPE — so the
    // same name can exist as both a document and a policy category.
    const existingCategory = await prisma.category.findFirst({
      where: { name, orgId, parentId: parentId || null, scope: scopeWhere(catScope) },
    });

    if (existingCategory) {
      throw new ApiError(409, parentId
        ? 'A subcategory with this name already exists under the selected parent'
        : 'A category with this name already exists at the root level');
    }

    const category = await prisma.category.create({
      data: {
        orgId,
        name,
        description: description || null,
        parentId: parentId || null,
        scope: catScope,
      },
      include: {
        parent: {
          select: { id: true, name: true },
        },
        _count: {
          select: {
            children: true,
            documents: true,
          },
        },
      },
    });

    return category;
  }

  /**
   * Seed the default policy categories for an org if it has none yet. Idempotent
   * (guarded by count); a concurrent seed hits the unique index and is ignored.
   */
  async ensurePolicyDefaults(orgId) {
    const count = await prisma.category.count({ where: { orgId, scope: 'policy' } });
    if (count > 0) return;
    try {
      await prisma.category.createMany({
        data: DEFAULT_POLICY_CATEGORIES.map((name) => ({
          orgId, name, description: null, parentId: null, scope: 'policy',
        })),
      });
    } catch {
      // Unique-index conflict from a concurrent first-load — safe to ignore.
    }
  }

  /**
   * Get all categories for an organization (flat list with hierarchy info).
   * `scope` filters to 'document' (default, incl. legacy null) or 'policy'.
   * When scope is 'policy', the default set is seeded first so it's never empty.
   */
  async getAllCategories(orgId, scope) {
    if (normScope(scope) === 'policy') {
      await this.ensurePolicyDefaults(orgId);
    }
    const categories = await prisma.category.findMany({
      where: { orgId, scope: scopeWhere(scope) },
      orderBy: { name: 'asc' },
      include: {
        parent: {
          select: { id: true, name: true },
        },
        children: {
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        },
        _count: {
          select: {
            children: true,
            documents: true,
          },
        },
      },
    });

    return categories;
  }

  /**
   * Get a single category by ID
   */
  async getCategoryById(id, orgId) {
    const category = await prisma.category.findFirst({
      where: { id, orgId },
      include: {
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

    if (!category) {
      throw new ApiError(404, 'Category not found');
    }

    return category;
  }

  /**
   * Update a category (name, description, parentId)
   */
  async updateCategory(id, orgId, data) {
    const category = await prisma.category.findFirst({
      where: { id, orgId },
    });

    if (!category) {
      throw new ApiError(404, 'Category not found');
    }

    // If changing parentId, validate the new parent
    if (data.parentId !== undefined) {
      if (data.parentId) {
        // Cannot set parent to itself
        if (data.parentId === id) {
          throw new ApiError(400, 'Cannot set a category as its own parent');
        }

        const parentCategory = await prisma.category.findFirst({
          where: { id: data.parentId, orgId },
        });
        if (!parentCategory) {
          throw new ApiError(404, 'Parent category not found');
        }
      }
    }

    // If changing name or parent, check for duplicates at the same level
    const effectiveParentId = data.parentId !== undefined ? (data.parentId || null) : category.parentId;
    if ((data.name && data.name !== category.name) || (data.parentId !== undefined && data.parentId !== category.parentId)) {
      const duplicateCategory = await prisma.category.findFirst({
        where: {
          name: data.name || category.name,
          orgId,
          parentId: effectiveParentId,
          scope: scopeWhere(category.scope),
          id: { not: id },
        },
      });

      if (duplicateCategory) {
        throw new ApiError(409, 'A category with this name already exists at the same level');
      }
    }

    const updateData = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.parentId !== undefined) updateData.parentId = data.parentId || null;

    const updatedCategory = await prisma.category.update({
      where: { id },
      data: updateData,
      include: {
        parent: {
          select: { id: true, name: true },
        },
        _count: {
          select: {
            children: true,
            documents: true,
          },
        },
      },
    });

    return updatedCategory;
  }

  /**
   * Delete a category (check if documents are using it first)
   */
  async deleteCategory(id, orgId) {
    const category = await prisma.category.findFirst({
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

    if (!category) {
      throw new ApiError(404, 'Category not found');
    }

    if (category._count.children > 0) {
      throw new ApiError(400, 'Cannot delete category that has sub-categories. Delete or reassign sub-categories first.');
    }

    if (category._count.documents > 0) {
      throw new ApiError(400, 'Cannot delete category that is assigned to documents. Reassign documents first.');
    }

    await prisma.category.delete({ where: { id } });

    return { message: 'Category deleted successfully' };
  }
}

export default new CategoryService();
