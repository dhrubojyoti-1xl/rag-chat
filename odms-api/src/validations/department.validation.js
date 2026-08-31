import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

export const createDepartmentSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(50).required()
      .messages({
        'string.empty': 'Department name is required',
        'string.min': 'Department name must be at least 2 characters',
        'string.max': 'Department name must not exceed 50 characters',
        'any.required': 'Department name is required',
      }),
    description: Joi.string().trim().max(500).allow('', null)
      .messages({
        'string.max': 'Description must not exceed 500 characters',
      }),
  }),
});

export const updateDepartmentSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(50)
      .messages({
        'string.min': 'Department name must be at least 2 characters',
        'string.max': 'Department name must not exceed 50 characters',
      }),
    description: Joi.string().trim().max(500).allow('', null)
      .messages({
        'string.max': 'Description must not exceed 500 characters',
      }),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
