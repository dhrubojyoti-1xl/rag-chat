import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

export const createCategorySchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(100).required()
      .messages({
        'string.empty': 'Category name is required',
        'string.min': 'Category name must be at least 2 characters',
        'string.max': 'Category name must not exceed 100 characters',
        'any.required': 'Category name is required',
      }),
    description: Joi.string().trim().max(500).allow('', null)
      .messages({
        'string.max': 'Description must not exceed 500 characters',
      }),
    parentId: objectId.allow(null, '')
      .messages({
        'string.pattern.name': 'Invalid parent category ID',
      }),
    scope: Joi.string().valid('document', 'policy').default('document'),
  }),
});

export const updateCategorySchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(100)
      .messages({
        'string.min': 'Category name must be at least 2 characters',
        'string.max': 'Category name must not exceed 100 characters',
      }),
    description: Joi.string().trim().max(500).allow('', null)
      .messages({
        'string.max': 'Description must not exceed 500 characters',
      }),
    parentId: objectId.allow(null, '')
      .messages({
        'string.pattern.name': 'Invalid parent category ID',
      }),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
