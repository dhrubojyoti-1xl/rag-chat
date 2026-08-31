import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

export const createWorkflowSchema = Joi.object({
  body: Joi.object({
    documentId: objectId.required()
      .messages({
        'any.required': 'Document is required',
        'string.pattern.name': 'Invalid document ID',
      }),
    workflowType: Joi.string().valid('sequential', 'parallel').default('sequential')
      .messages({
        'any.only': 'Workflow type must be either sequential or parallel',
      }),
    approverIds: Joi.array().items(objectId).min(1).max(20).required()
      .messages({
        'array.min': 'At least one approver is required',
        'array.max': 'Maximum 20 approvers allowed',
        'any.required': 'Approvers are required',
      }),
  }),
});

export const approveRejectSchema = Joi.object({
  body: Joi.object({
    comments: Joi.string().trim().max(1000).allow('', null)
      .messages({
        'string.max': 'Comments must not exceed 1000 characters',
      }),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
