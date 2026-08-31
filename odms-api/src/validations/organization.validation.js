import Joi from "joi";

export const createOrgSchema = Joi.object({
  body: Joi.object({
    orgName: Joi.string()
      .trim()
      .min(2)
      .max(50)
      .pattern(/^(?=.*[a-zA-Z])[a-zA-Z0-9\s]+$/)
      .required()
      .messages({
        "string.empty": "Organisation Name cannot be empty or only whitespace.",
        "string.pattern.base":
          "Organisation Name must include at least one letter and may only contain letters, numbers, and spaces.",
      }),
    adminFirstName: Joi.string().min(1).max(50).required(),
    adminLastName: Joi.string().min(1).max(50).required(),
    adminEmail: Joi.string().email().required(),
    adminPhone: Joi.string()
      .max(20)
      .pattern(/^[0-9+\s()-]*$/)
      .allow("", null)
      .messages({
        "string.max": "Admin Contact Number must not exceed 20 characters.",
        "string.pattern.base":
          "Contact Number can only contain digits and + ( ) - and spaces.",
      }),
    // Any plan KEY is accepted here (built-in or custom from Plan Management);
    // the controller verifies the key actually exists in the DB before creating.
    subscriptionPlan: Joi.string().default("free"),
    billingCycle: Joi.string().valid("monthly", "yearly").default("monthly"),
  }),
});

// Public self-registration schema (same as create but subscriptionPlan not needed)
export const registerOrgSchema = Joi.object({
  body: Joi.object({
    orgName: Joi.string()
      .trim()
      .min(2)
      .max(50)
      .pattern(/^(?=.*[a-zA-Z])[a-zA-Z0-9\s]+$/)
      .required()
      .messages({
        "string.empty": "Organisation Name cannot be empty or only whitespace.",
        "string.pattern.base":
          "Organisation Name must include at least one letter and may only contain letters, numbers, and spaces.",
      }),
    adminFirstName: Joi.string().min(1).max(50).required(),
    adminLastName: Joi.string().min(1).max(50).required(),
    adminEmail: Joi.string().email().required(),
    adminPhone: Joi.string()
      .max(20)
      .pattern(/^[0-9+\s()-]*$/)
      .allow("", null)
      .messages({
        "string.max": "Contact Number must not exceed 20 characters.",
        "string.pattern.base":
          "Contact Number can only contain digits and + ( ) - and spaces.",
      }),
    // Plan selection is REQUIRED — a self-registering org must explicitly pick a
    // plan (the controller then verifies the key exists in the DB). This is the
    // server-side guard behind the registration UI's "select a plan" rule.
    subscriptionPlan: Joi.string().trim().min(1).required().messages({
      "any.required": "Please select a plan to continue.",
      "string.empty": "Please select a plan to continue.",
    }),
    // Referral attribution code passed by the /register?ref=<code> link.
    // Optional — most signups don't have one. MUST be declared here because
    // the validate middleware runs with `stripUnknown: true` and would
    // otherwise remove `ref` from the body before the controller could
    // read it, silently breaking referral tracking (the tester's bug).
    ref: Joi.string()
      .trim()
      .uppercase()
      .max(16)
      .pattern(/^[A-Z0-9]+$/)
      .allow("", null)
      .messages({
        "string.pattern.base": "Invalid referral code format.",
      }),
  }),
});

export const updateOrgSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().min(2).max(100),
    address: Joi.string().max(500).allow("", null),
    phone: Joi.string().max(20).allow("", null),
    email: Joi.string().email().allow("", null),
  }),
  params: Joi.object({
    id: Joi.string().required(),
  }),
});
