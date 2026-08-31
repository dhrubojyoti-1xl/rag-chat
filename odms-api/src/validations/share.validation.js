import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

export const createShareLinkSchema = Joi.object({
  body: Joi.object({
    documentId: objectId.required()
      .messages({
        'any.required': 'Document is required',
        'string.pattern.name': 'Invalid document ID',
      }),
    permissions: Joi.string().valid('view', 'download').default('view')
      .messages({
        'any.only': 'Permissions must be either view or download',
      }),
    expiresAt: Joi.date().iso().min('now').allow(null)
      .messages({
        'date.min': 'Expiry date must be in the future',
        'date.format': 'Invalid date format',
      }),
    password: Joi.string().min(4).max(50).allow('', null)
      .messages({
        'string.min': 'Password must be at least 4 characters',
        'string.max': 'Password must not exceed 50 characters',
      }),
  }),
});

export const accessShareLinkSchema = Joi.object({
  body: Joi.object({
    password: Joi.string().max(50).allow('', null),
  }),
  params: Joi.object({
    token: Joi.string().required()
      .messages({
        'any.required': 'Share token is required',
      }),
  }),
});
