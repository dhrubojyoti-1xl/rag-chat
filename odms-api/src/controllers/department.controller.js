import departmentService from '../services/department.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createDepartment = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { name, description } = req.body;

  const department = await departmentService.createDepartment({
    orgId,
    name,
    description,
  });

  res.status(201).json(new ApiResponse(201, { department }, 'Department created successfully'));
});

export const getAllDepartments = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const departments = await departmentService.getAllDepartments(orgId);

  res.json(new ApiResponse(200, { departments }, 'Departments retrieved'));
});

export const getDepartmentById = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const department = await departmentService.getDepartmentById(req.params.id, orgId);

  res.json(new ApiResponse(200, { department }, 'Department details retrieved'));
});

export const updateDepartment = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const department = await departmentService.updateDepartment(req.params.id, orgId, req.body);

  res.json(new ApiResponse(200, { department }, 'Department updated successfully'));
});

export const deleteDepartment = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  await departmentService.deleteDepartment(req.params.id, orgId);

  res.json(new ApiResponse(200, null, 'Department deleted successfully'));
});
