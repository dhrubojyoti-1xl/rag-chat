import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

const validPermissions = [
  'documents:read', 'documents:create', 'documents:update', 'documents:delete', 'documents:download', 'documents:sign',
  'users:read', 'users:create', 'users:update', 'users:delete',
  'roles:read', 'roles:create', 'roles:update', 'roles:delete',
  'departments:read', 'departments:create', 'departments:update', 'departments:delete',
  'folders:read', 'folders:create', 'folders:update', 'folders:delete',
  'policies:read', 'policies:view', 'policies:download', 'policies:create', 'policies:submit',
  'comments:read', 'comments:create', 'comments:update', 'comments:delete',
  'audit:read',
  'reports:read',
  'settings:read', 'settings:update',
];

export const createRoleSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(50).required()
      .messages({
        'string.empty': 'Role name is required',
        'string.min': 'Role name must be at least 2 characters',
        'string.max': 'Role name must not exceed 50 characters',
        'any.required': 'Role name is required',
      }),
    permissions: Joi.array().items(
      Joi.string().valid(...validPermissions)
    ).min(1).required()
      .messages({
        'any.only': 'Invalid permission value',
        'array.min': 'At least one permission must be selected',
        'any.required': 'Permissions are required',
      }),
  }),
});

export const updateRoleSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(50)
      .messages({
        'string.min': 'Role name must be at least 2 characters',
        'string.max': 'Role name must not exceed 50 characters',
      }),
    permissions: Joi.array().items(
      Joi.string().valid(...validPermissions)
    ).messages({
      'any.only': 'Invalid permission value',
    }),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
