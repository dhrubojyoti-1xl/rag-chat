import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

export const createCommentSchema = Joi.object({
  body: Joi.object({
    content: Joi.string().trim().min(1).max(5000).required()
      .messages({
        'string.empty': 'Comment cannot be empty',
        'string.min': 'Comment is too short',
        'string.max': 'Comment must not exceed 5000 characters',
        'any.required': 'Comment content is required',
      }),
    parentId: objectId.allow(null, '')
      .messages({
        'string.pattern.name': 'Invalid parent comment ID',
      }),
  }),
  params: Joi.object({
    documentId: objectId.required(),
  }),
});

export const updateCommentSchema = Joi.object({
  body: Joi.object({
    content: Joi.string().trim().min(1).max(5000).required()
      .messages({
        'string.empty': 'Comment cannot be empty',
        'string.min': 'Comment is too short',
        'string.max': 'Comment must not exceed 5000 characters',
        'any.required': 'Comment content is required',
      }),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
