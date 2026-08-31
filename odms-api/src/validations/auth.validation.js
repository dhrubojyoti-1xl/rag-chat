import Joi from 'joi';

export const loginSchema = Joi.object({
  body: Joi.object({
    email: Joi.string().trim().lowercase().email().max(100).required()
      .messages({
        'string.email': 'Please enter a valid email address',
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
      }),
    password: Joi.string().required()
      .messages({
        'string.empty': 'Password is required',
        'any.required': 'Password is required',
      }),
  }),
});

export const verify2faSchema = Joi.object({
  body: Joi.object({
    tempToken: Joi.string().required(),
    code: Joi.string().length(6).pattern(/^\d{6}$/).required()
      .messages({
        'string.length': 'Verification code must be exactly 6 digits',
        'string.pattern.base': 'Verification code must contain only digits',
        'any.required': 'Verification code is required',
      }),
  }),
});

export const setup2faSchema = Joi.object({
  body: Joi.object({
    tempToken: Joi.string().required(),
  }),
});

export const confirm2faSchema = Joi.object({
  body: Joi.object({
    tempToken: Joi.string().required(),
    code: Joi.string().length(6).pattern(/^\d{6}$/).required()
      .messages({
        'string.length': 'Verification code must be exactly 6 digits',
        'string.pattern.base': 'Verification code must contain only digits',
        'any.required': 'Verification code is required',
      }),
  }),
});

export const refreshTokenSchema = Joi.object({
  body: Joi.object({
    refreshToken: Joi.string().required(),
  }),
});

export const switchOrgSchema = Joi.object({
  body: Joi.object({
    orgId: Joi.string().hex().length(24).required()
      .messages({
        'string.hex': 'A valid company must be selected.',
        'string.length': 'A valid company must be selected.',
        'any.required': 'A company is required.',
      }),
  }),
});

export const updateProfileSchema = Joi.object({
  body: Joi.object({
    firstName: Joi.string().trim().min(2).max(50).pattern(/^[a-zA-Z\s'-]+$/)
      .messages({
        'string.min': 'First name must be at least 2 characters',
        'string.max': 'First name must not exceed 50 characters',
        'string.pattern.base': 'First name can only contain letters, spaces, hyphens, and apostrophes',
      }),
    lastName: Joi.string().trim().min(2).max(50).pattern(/^[a-zA-Z\s'-]+$/)
      .messages({
        'string.min': 'Last name must be at least 2 characters',
        'string.max': 'Last name must not exceed 50 characters',
        'string.pattern.base': 'Last name can only contain letters, spaces, hyphens, and apostrophes',
      }),
    phone: Joi.string().trim().max(20).pattern(/^[+]?[\d\s()-]{7,20}$/).allow('', null)
      // Indian mobile numbers start with 6–9. Enforce it for a 10-digit local
      // number (no country code); international +CC numbers keep their own rules.
      .custom((value, helpers) => {
        const digits = String(value || '').replace(/\D/g, '');
        if (!String(value || '').trim().startsWith('+') && digits.length === 10 && !/^[6-9]/.test(digits)) {
          return helpers.error('any.invalid');
        }
        return value;
      })
      .messages({
        'string.max': 'Phone number must not exceed 20 characters',
        'string.pattern.base': 'Please enter a valid phone number',
        'any.invalid': 'Contact Number must start with a digit between 6 and 9',
      }),
  }),
});

export const forgotPasswordSchema = Joi.object({
  body: Joi.object({
    email: Joi.string().trim().lowercase().email().max(100).required()
      .messages({
        'string.email': 'Please enter a valid email address',
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
      }),
  }),
});

export const resetPasswordSchema = Joi.object({
  body: Joi.object({
    token: Joi.string().required()
      .messages({ 'any.required': 'Reset token is required' }),
    newPassword: Joi.string().min(8).max(16).required()
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?])/)
      .messages({
        'string.min': 'Password must be at least 8 characters.',
        'string.max': 'Password must not exceed 16 characters.',
        'string.pattern.base': 'Password must include uppercase, lowercase, a number, and a special character.',
        'any.required': 'New password is required.',
      }),
  }),
});

export const changePasswordSchema = Joi.object({
  body: Joi.object({
    currentPassword: Joi.string().min(8).max(16).required()
      .messages({
        'string.empty': 'Current Password is required.',
        'any.required': 'Current Password is required.',
        'string.min': 'Current Password must be at least 8 characters.',
        'string.max': 'Current Password must not exceed 16 characters.',
      }),
    newPassword: Joi.string().min(8).max(16).required()
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?])/)
      .messages({
        'string.min': 'New Password must be at least 8 characters.',
        'string.max': 'New Password must not exceed 16 characters.',
        'string.pattern.base': 'New Password must include uppercase, lowercase, a number, and a special character.',
        'any.required': 'New Password is required.',
      }),
  }),
});
