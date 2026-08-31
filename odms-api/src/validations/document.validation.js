import Joi from 'joi';

// MongoDB ObjectId pattern (24-character hex string)
const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

// Shared validators for the document title — kept in sync with the frontend
// rules.documentTitle() helper so a direct API call can't bypass the UI.
const noEmoji = (value, helpers) => {
  if (typeof value === 'string' && /\p{Extended_Pictographic}/u.test(value)) {
    return helpers.error('string.emoji');
  }
  return value;
};
const hasAlphanumeric = (value, helpers) => {
  if (typeof value === 'string' && value.trim() && !/[\p{L}\p{N}]/u.test(value)) {
    return helpers.error('string.alphanumericRequired');
  }
  return value;
};
const documentTitleMessages = {
  'string.empty': 'Document Title is required',
  'string.min': 'Document Title must be at least 1 character',
  'string.max': 'Document Title must not exceed 255 characters',
  'string.emoji': 'Document Title cannot contain emojis or pictographic symbols',
  'string.alphanumericRequired': 'Document Title must contain at least one letter or number',
  'any.required': 'Document Title is required',
};

export const createDocumentSchema = Joi.object({
  body: Joi.object({
    title: Joi.string().min(1).max(255)
      .custom(noEmoji)
      .custom(hasAlphanumeric)
      .required()
      .messages(documentTitleMessages),
    description: Joi.string().max(2000).allow('', null),
    categoryId: objectId.allow(null, ''),
    folderId: objectId.allow(null, ''),
    departmentId: objectId.allow(null, ''),
    expiryDate: Joi.date().iso().allow(null, ''),
    renewalDate: Joi.date().iso().allow(null, ''),
    reminderDaysBefore: Joi.number().integer().min(1).max(365).default(30),
    isRenewable: Joi.alternatives().try(
      Joi.boolean(),
      Joi.string().valid('true', 'false')
    ).default(false),
    tagIds: Joi.alternatives().try(
      Joi.array().items(objectId),
      Joi.string() // Allow JSON string from multipart form
    ).allow(null, ''),
    metadata: Joi.alternatives().try(
      Joi.object(),
      Joi.string() // Allow JSON string from multipart form
    ).allow(null, ''),
    visibility: Joi.string().valid('private', 'department', 'organization').default('organization'),
    notes: Joi.string().max(500).allow('', null),
    isTemplate: Joi.alternatives().try(
      Joi.boolean(),
      Joi.string().valid('true', 'false')
    ).default(false),
  }),
});

export const updateDocumentSchema = Joi.object({
  body: Joi.object({
    title: Joi.string().min(1).max(255)
      .custom(noEmoji)
      .custom(hasAlphanumeric)
      .messages(documentTitleMessages),
    description: Joi.string().max(2000).allow('', null),
    categoryId: objectId.allow(null, ''),
    folderId: objectId.allow(null, ''),
    departmentId: objectId.allow(null, ''),
    expiryDate: Joi.date().iso().allow(null, ''),
    renewalDate: Joi.date().iso().allow(null, ''),
    reminderDaysBefore: Joi.number().integer().min(1).max(365),
    isRenewable: Joi.boolean(),
    status: Joi.string().valid('active', 'archived'),
    tagIds: Joi.array().items(objectId),
    metadata: Joi.object().allow(null),
    visibility: Joi.string().valid('private', 'department', 'organization'),
    isTemplate: Joi.boolean(),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
