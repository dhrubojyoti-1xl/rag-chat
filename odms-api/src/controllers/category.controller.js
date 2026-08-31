import categoryService from '../services/category.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createCategory = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { name, description, parentId, scope } = req.body;

  const category = await categoryService.createCategory({
    orgId,
    name,
    description,
    parentId,
    scope,
  });

  res.status(201).json(new ApiResponse(201, { category }, 'Category created successfully'));
});

export const getAllCategories = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  // scope: 'document' (default) or 'policy' — filters which categories to return.
  const categories = await categoryService.getAllCategories(orgId, req.query.scope);

  res.json(new ApiResponse(200, { categories }, 'Categories retrieved'));
});

export const getCategoryById = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const category = await categoryService.getCategoryById(req.params.id, orgId);

  res.json(new ApiResponse(200, { category }, 'Category details retrieved'));
});

export const updateCategory = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const category = await categoryService.updateCategory(req.params.id, orgId, req.body);

  res.json(new ApiResponse(200, { category }, 'Category updated successfully'));
});

export const deleteCategory = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  await categoryService.deleteCategory(req.params.id, orgId);

  res.json(new ApiResponse(200, null, 'Category deleted successfully'));
});
