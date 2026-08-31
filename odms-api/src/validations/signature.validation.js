import Joi from 'joi';

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/, 'ObjectId');

const signaturePlacement = Joi.object({
  page: Joi.number().integer().min(1).required(),
  x: Joi.number().min(0).required(),
  y: Joi.number().min(0).required(),
  width: Joi.number().min(10).required(),
  height: Joi.number().min(10).required(),
});

export const createSignatureRequestSchema = Joi.object({
  body: Joi.object({
    documentId: objectId.required()
      .messages({
        'any.required': 'Document is required',
        'string.pattern.name': 'Invalid document ID',
      }),
    signerUserId: objectId.required()
      .messages({
        'any.required': 'Signer is required',
        'string.pattern.name': 'Invalid signer ID',
      }),
    // The requester may place a signature box on a single page (object) or on
    // several pages (array). The web app always sends an array; accept both so
    // a single-object payload from any other caller still validates.
    signaturePosition: Joi.alternatives()
      .try(signaturePlacement, Joi.array().items(signaturePlacement))
      .allow(null),
    // Optional free-text reason for the request — shown to the signer and in
    // the Sent tab's "Reason" column. Stripped by validate() if omitted here.
    reason: Joi.string().trim().max(1000).allow('', null)
      .messages({
        'string.max': 'Reason must not exceed 1000 characters',
      }),
  }),
});

export const signDocumentSchema = Joi.object({
  body: Joi.object({
    signatureId: objectId.allow(null, ''),
    signaturePosition: Joi.object({
      page: Joi.number().integer().min(1).required(),
      x: Joi.number().min(0).required(),
      y: Joi.number().min(0).required(),
      width: Joi.number().min(10).required(),
      height: Joi.number().min(10).required(),
    }).allow(null),
    signaturePositions: Joi.array().items(
      Joi.object({
        page: Joi.number().integer().min(1).required(),
        x: Joi.number().min(0).required(),
        y: Joi.number().min(0).required(),
        width: Joi.number().min(10).required(),
        height: Joi.number().min(10).required(),
      })
    ).allow(null),
  }),
  params: Joi.object({
    requestId: objectId.required()
      .messages({
        'any.required': 'Request ID is required',
        'string.pattern.name': 'Invalid request ID',
      }),
  }),
});

export const forwardSignatureSchema = Joi.object({
  body: Joi.object({
    signerUserId: objectId.required()
      .messages({
        'any.required': 'New signer is required',
        'string.pattern.name': 'Invalid signer ID',
      }),
    note: Joi.string().trim().max(500).allow('', null)
      .messages({
        'string.max': 'Forward note must not exceed 500 characters',
      }),
  }),
  params: Joi.object({
    requestId: objectId.required()
      .messages({
        'any.required': 'Request ID is required',
        'string.pattern.name': 'Invalid request ID',
      }),
  }),
});

export const declineSignatureSchema = Joi.object({
  body: Joi.object({
    reason: Joi.string().trim().max(1000).allow('', null)
      .messages({
        'string.max': 'Reason must not exceed 1000 characters',
      }),
  }),
  params: Joi.object({
    requestId: objectId.required()
      .messages({
        'any.required': 'Request ID is required',
        'string.pattern.name': 'Invalid request ID',
      }),
  }),
});
