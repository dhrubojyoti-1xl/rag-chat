import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

export const createUserSchema = Joi.object({
  body: Joi.object({
    firstName: Joi.string().trim().min(2).max(50).pattern(/^[a-zA-Z\s'-]+$/).required()
      .messages({
        'string.empty': 'First name is required',
        'string.min': 'First name must be at least 2 characters',
        'string.max': 'First name must not exceed 50 characters',
        'string.pattern.base': 'First name can only contain letters, spaces, hyphens, and apostrophes',
        'any.required': 'First name is required',
      }),
    lastName: Joi.string().trim().min(2).max(50).pattern(/^[a-zA-Z\s'-]+$/).required()
      .messages({
        'string.empty': 'Last name is required',
        'string.min': 'Last name must be at least 2 characters',
        'string.max': 'Last name must not exceed 50 characters',
        'string.pattern.base': 'Last name can only contain letters, spaces, hyphens, and apostrophes',
        'any.required': 'Last name is required',
      }),
    email: Joi.string().trim().lowercase().email().max(100).required()
      .messages({
        'string.email': 'Please enter a valid email address',
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
      }),
    phone: Joi.string().trim().max(20).pattern(/^[+]?[\d\s()-]{7,20}$/).allow('', null)
      .messages({
        'string.max': 'Phone number must not exceed 20 characters',
        'string.pattern.base': 'Please enter a valid phone number',
      }),
    roleName: Joi.string().trim().min(2).max(50).required()
      .messages({
        'string.empty': 'Role is required',
        'any.required': 'Role is required',
      }),
    departmentId: objectId.allow(null, ''),
  }),
});

export const updateUserSchema = Joi.object({
  body: Joi.object({
    firstName: Joi.string().trim().min(2).max(50).pattern(/^[a-zA-Z\s'-]+$/)
      .messages({
        'string.min': 'First name must be at least 2 characters',
        'string.max': 'First name must not exceed 50 characters',
        'string.pattern.base': 'First name can only contain letters, spaces, hyphens, and apostrophes',
      }),
    lastName: Joi.string().trim().min(2).max(50).pattern(/^[a-zA-Z\s'-]+$/)
      .messages({
        'string.min': 'Last name must be at least 2 characters',
        'string.max': 'Last name must not exceed 50 characters',
        'string.pattern.base': 'Last name can only contain letters, spaces, hyphens, and apostrophes',
      }),
    phone: Joi.string().trim().max(20).pattern(/^[+]?[\d\s()-]{7,20}$/).allow('', null)
      .messages({
        'string.max': 'Phone number must not exceed 20 characters',
        'string.pattern.base': 'Please enter a valid phone number',
      }),
    roleName: Joi.string().trim().min(2).max(50),
    roleId: objectId,
    departmentId: objectId.allow(null, ''),
    status: Joi.string().valid('active', 'inactive')
      .messages({
        'any.only': 'Status must be either active or inactive',
      }),
  }),
  params: Joi.object({
    id: Joi.string().required(),
  }),
});
