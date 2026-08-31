import Joi from 'joi';
import config from '../config/index.js';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

const { limits } = config.assistant;

/**
 * Company Assistant request validation.
 *
 * Bounds every client-supplied field before it reaches the service, so an
 * oversized or malformed request is rejected at the edge rather than becoming
 * an oversized prompt (and an oversized bill). Express's own 10 MB JSON body
 * limit is the outer guard; these are the semantic ones.
 */
export const askSchema = Joi.object({
  body: Joi.object({
    question: Joi.string()
      .trim()
      .min(2)
      .max(limits.maxQuestionChars)
      .required()
      .messages({
        'string.empty': 'Please enter a question.',
        'string.min': 'Please enter a slightly longer question.',
        'string.max': `A question must not exceed ${limits.maxQuestionChars} characters.`,
        'any.required': 'Please enter a question.',
      }),

    // Prior turns from this browser session. Trimmed again server-side
    // (sanitiseHistory); the cap here simply stops an absurd payload early.
    // It cannot widen retrieval — that is driven by the question and the
    // authenticated user's permissions alone.
    history: Joi.array()
      .items(
        Joi.object({
          role: Joi.string().valid('user', 'assistant').required(),
          content: Joi.string().allow('').max(limits.maxQuestionChars).required(),
        }),
      )
      .max(limits.maxHistoryMessages * 2)
      .default([])
      .messages({
        'array.max': 'The conversation is too long. Please start a new chat.',
      }),
  }),
});

export const summariseDocumentSchema = Joi.object({
  params: Joi.object({
    id: objectId.required().messages({
      'string.pattern.name': 'Invalid document ID',
      'any.required': 'A document ID is required',
    }),
  }),
});

export const reindexSchema = Joi.object({
  body: Joi.object({
    // `force` re-extracts every source even when its content hash is unchanged.
    force: Joi.boolean().default(false),
  }),
});

export default { askSchema, summariseDocumentSchema, reindexSchema };
