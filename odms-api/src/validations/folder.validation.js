import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

// Reject names that contain any Unicode emoji / pictographic symbol. Without
// this, a direct API call could bypass the client-side check and persist a
// folder named "🎉🎉🎉".
const noEmoji = (value, helpers) => {
  if (typeof value === 'string' && /\p{Extended_Pictographic}/u.test(value)) {
    return helpers.error('string.emoji');
  }
  return value;
};

// Require at least one letter or digit so "//" or "<>" can't be persisted as
// a folder name through a direct API call.
const hasAlphanumeric = (value, helpers) => {
  if (typeof value === 'string' && !/[\p{L}\p{N}]/u.test(value)) {
    return helpers.error('string.alphanumericRequired');
  }
  return value;
};

// Block filesystem-reserved characters and control characters. Same set
// Windows forbids in filenames + the HTML-injection brackets.
// eslint-disable-next-line no-control-regex
const ILLEGAL_NAME_CHARS = /[<>:"/\\|?*\x00-\x1F]/;
const noIllegalChars = (value, helpers) => {
  if (typeof value === 'string' && ILLEGAL_NAME_CHARS.test(value)) {
    return helpers.error('string.illegalChars');
  }
  return value;
};

const folderNameMessages = {
  'string.empty': 'Folder name is required',
  'string.min': 'Folder name must be at least 2 characters',
  'string.max': 'Folder name must not exceed 100 characters',
  'string.emoji': 'Folder name cannot contain emojis or pictographic symbols',
  'string.alphanumericRequired': 'Folder name must contain at least one letter or number',
  'string.illegalChars': 'Folder name cannot contain any of these characters: < > : " / \\ | ? *',
  'any.required': 'Folder name is required',
};

export const createFolderSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(100)
      .custom(noEmoji)
      .custom(hasAlphanumeric)
      .custom(noIllegalChars)
      .required()
      .messages(folderNameMessages),
    parentId: objectId.allow(null, ''),
    departmentId: objectId.allow(null, ''),
  }),
});

export const updateFolderSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(100)
      .custom(noEmoji)
      .custom(hasAlphanumeric)
      .custom(noIllegalChars)
      .messages(folderNameMessages),
    parentId: objectId.allow(null, ''),
    departmentId: objectId.allow(null, ''),
  }),
  params: Joi.object({
    id: objectId.required(),
  }),
});
