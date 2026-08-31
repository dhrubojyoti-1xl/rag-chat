/**
 * Centralized Validation Rules & Helpers for Ant Design Forms
 * Used across all frontend forms for consistent validation.
 */

// ── Regex Patterns ──────────────────────────────────────
export const PATTERNS = {
  EMAIL: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
  PHONE: /^[+]?[\d\s()-]{7,20}$/,
  PHONE_CHARS: /^[+\d\s()-]*$/,
  NAME: /^[a-zA-Z\s'-]+$/,
  SLUG: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  NO_ONLY_SPACES: /\S/,
  STRONG_PASSWORD:
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?])/,
  ALPHA_NUMERIC_SPACE: /^[a-zA-Z0-9\s_-]+$/,
};

// ── Field Length Limits ─────────────────────────────────
export const LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 50,
  EMAIL_MAX: 100,
  PHONE_MAX: 13,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 16,
  ROLE_NAME_MIN: 2,
  ROLE_NAME_MAX: 50,
  DEPARTMENT_NAME_MAX: 50,
  CATEGORY_NAME_MAX: 50,
  DESCRIPTION_MAX: 500,
  DOCUMENT_TITLE_MIN: 3,
  DOCUMENT_TITLE_MAX: 255,
  POLICY_NAME_MIN: 3,
  POLICY_NAME_MAX: 100,
  COMPANY_NAME_MIN: 2,
  COMPANY_NAME_MAX: 100,
  DOCUMENT_DESC_MAX: 2000,
  COMMENT_MIN: 1,
  COMMENT_MAX: 5000,
  ORG_NAME_MIN: 2,
  ORG_NAME_MAX: 50,
  ADDRESS_MAX: 500,
  SLUG_MAX: 60,
  SEARCH_MAX: 200,
  SHARE_PASSWORD_MIN: 4,
  SHARE_PASSWORD_MAX: 50,
  REASON_MAX: 1000,
};

// ── Reusable Ant Design Form Rules ──────────────────────

export const rules = {
  required: (fieldName = "This field") => ({
    required: true,
    message: `${fieldName} is required.`,
  }),

  email: (fieldLabel = "Email ID") => [
    { required: true, message: `${fieldLabel} is required.` },
    {
      // One consolidated message. Trims surrounding whitespace first (so a
      // pasted " john@gmail.com " validates). Strict pattern catches edge cases
      // the permissive RFC check allows: trailing hyphens, consecutive dots,
      // leading specials, missing TLD. TLD is capped at 12 chars — real ones
      // rarely exceed 12 (e.g., .accountants, .construction), so this rejects
      // gibberish like "user@gmail.com.hgggfuuvgugfy" while accepting the
      // vast majority of legitimate emails. Also enforces the max length.
      validator(_, value) {
        if (!value) return Promise.resolve();
        const v = String(value).trim();
        const ok =
          v.length <= LIMITS.EMAIL_MAX &&
          /^[a-zA-Z0-9]+(?:[._+-][a-zA-Z0-9]+)*@[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*\.[a-zA-Z]{2,12}$/.test(v);
        if (!ok) return Promise.reject(new Error(`Please enter a valid ${fieldLabel}.`));
        // Known consumer providers have FIXED domains, so anything appended to
        // them ("gmail.com.iffiriririr") or a subdomain of them
        // ("x.gmail.com") is invalid — the generic format check above can't
        // catch this because "gmail.com.xyz" is structurally the same as a real
        // "company.com.au". This targets the common typo without touching
        // corporate or country domains.
        const domain = (v.split("@")[1] || "").toLowerCase();
        const KNOWN_PROVIDERS = [
          "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "rocketmail.com",
          "outlook.com", "hotmail.com", "live.com", "msn.com",
          "icloud.com", "me.com", "mac.com", "aol.com",
          "protonmail.com", "proton.me", "zoho.com", "gmx.com",
        ];
        const providerMisuse = KNOWN_PROVIDERS.some(
          (p) => domain !== p && (domain.startsWith(`${p}.`) || domain.endsWith(`.${p}`)),
        );
        if (providerMisuse) return Promise.reject(new Error(`Please enter a valid ${fieldLabel}.`));
        return Promise.resolve();
      },
    },
  ],

  password: (fieldLabel = "Password") => [
    { required: true, message: `${fieldLabel} is required.` },
    {
      // One consolidated message instead of stacking length + strength errors.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (
          value.length < LIMITS.PASSWORD_MIN ||
          value.length > LIMITS.PASSWORD_MAX ||
          !PATTERNS.STRONG_PASSWORD.test(value)
        ) {
          return Promise.reject(
            new Error(
              `${fieldLabel} must be ${LIMITS.PASSWORD_MIN}-${LIMITS.PASSWORD_MAX} characters and include at least one uppercase letter, one lowercase letter, one number, and one special character.`,
            ),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  currentPassword: () => [
    { required: true, message: "Current Password is required." },
    {
      min: LIMITS.PASSWORD_MIN,
      message: `Current Password must be at least ${LIMITS.PASSWORD_MIN} characters.`,
    },
    {
      max: LIMITS.PASSWORD_MAX,
      message: `Current Password must not exceed ${LIMITS.PASSWORD_MAX} characters.`,
    },
  ],

  confirmPassword: (fieldName = "newPassword") => [
    { required: true, message: "Confirm New Password is required." },
    ({ getFieldValue }) => ({
      validator(_, value) {
        if (!value || getFieldValue(fieldName) === value) {
          return Promise.resolve();
        }
        return Promise.reject(new Error("Passwords do not match."));
      },
    }),
  ],

  // Single consolidated validator. Previously this was split into min / max /
  // pattern rules — but on bad input (e.g. "4"), several would fail at once
  // and AntD stacked all of their messages under the field, which testers
  // flagged as confusing. Now we surface ONE message at a time: the required
  // hint when empty, and a single "Please enter a valid …" sentence
  // otherwise that lists every constraint at once.
  firstName: (fieldLabel = "First Name") => [
    { required: true, whitespace: true, message: `${fieldLabel} is required.` },
    {
      validator(_, value) {
        if (!value) return Promise.resolve();
        const trimmed = value.trim();
        if (
          trimmed.length < LIMITS.NAME_MIN ||
          trimmed.length > LIMITS.NAME_MAX ||
          !PATTERNS.NAME.test(trimmed)
        ) {
          return Promise.reject(
            new Error(
              `Please enter a valid ${fieldLabel} (${LIMITS.NAME_MIN}–${LIMITS.NAME_MAX} characters, letters only, spaces, hyphens, and apostrophes.).`
            )
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Warn (not error) when the user hits the maxLength cap. The input's
      // `maxLength` prop silently blocks further typing; the tester
      // reported that the field then gave no feedback about *why* input
      // stopped. This warningOnly rule surfaces "Maximum 50 characters
      // reached." underneath the field in yellow — clear feedback without
      // marking the value invalid.
      warningOnly: true,
      validator(_, value) {
        if (value && value.length === LIMITS.NAME_MAX) {
          return Promise.reject(
            new Error(`Maximum ${LIMITS.NAME_MAX} characters reached.`),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  lastName: (fieldLabel = "Last Name") => [
    { required: true, whitespace: true, message: `${fieldLabel} is required.` },
    {
      validator(_, value) {
        if (!value) return Promise.resolve();
        const trimmed = value.trim();
        if (
          trimmed.length < LIMITS.NAME_MIN ||
          trimmed.length > LIMITS.NAME_MAX ||
          !PATTERNS.NAME.test(trimmed)
        ) {
          return Promise.reject(
            new Error(
              `Please enter a valid ${fieldLabel} (${LIMITS.NAME_MIN}–${LIMITS.NAME_MAX} characters, letters only, spaces, hyphens, and apostrophes.).`
            )
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Same max-reached warning as firstName above.
      warningOnly: true,
      validator(_, value) {
        if (value && value.length === LIMITS.NAME_MAX) {
          return Promise.reject(
            new Error(`Maximum ${LIMITS.NAME_MAX} characters reached.`),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  // `countryCode` (e.g. "+91") is optional — pass it for fields where the code
  // is chosen in a separate selector so country-specific rules (like India's
  // 6–9 mobile prefix) apply only to the right country.
  phone: (countryCode) => [
    {
      pattern: PATTERNS.PHONE_CHARS,
      message: "Only numbers, spaces, +, -, (, ) are allowed.",
    },
    // NOTE: no string-length `max` rule here. It used to be `max: 13` (the
    // number of digits in a `+CC XXXXXXXXXX` string) but that also counted
    // the `+`, spaces, hyphens, and parens in the format placeholder — so
    // typing the exact placeholder "+91 98765 43210" (15 chars) failed
    // validation even though it's a valid Indian mobile with 12 digits.
    // The digit-count validator below enforces the real length constraint:
    // 10-15 digits with country code, exactly 10 without. Any excess
    // typing is capped by the input's `maxLength` prop at the UI level.
    {
      validator(_, value) {
        if (!value || !value.trim()) return Promise.resolve();
        const trimmed = value.trim();
        const digitCount = (trimmed.match(/\d/g) || []).length;
        const hasCountryCode = trimmed.startsWith("+");

        if (digitCount === 0) {
          return Promise.reject(
            new Error("Please enter a valid Contact Number."),
          );
        }
        if (hasCountryCode) {
          // With country code: allow 10–15 digits (e.g., +91 98765 43210 = 12 digits)
          if (digitCount < 10) {
            return Promise.reject(
              new Error("Contact Number must have at least 10 digits."),
            );
          }
          if (digitCount > 15) {
            return Promise.reject(
              new Error("Contact Number must not exceed 15 digits."),
            );
          }
        } else {
          // The country code is selected separately, so the local number itself
          // must be exactly 10 digits. One clear, consistent message for both
          // too-few and too-many digits.
          if (digitCount !== 10) {
            return Promise.reject(
              new Error("Contact Number must be exactly 10 digits."),
            );
          }
          // Indian mobile numbers always start with 6–9. Only enforce this when
          // India (+91) is the selected country — other countries have their own
          // rules and a valid US/UK number can start with 1–5.
          if (countryCode === "+91" && !/^[6-9]/.test(trimmed.replace(/\D/g, ""))) {
            return Promise.reject(
              new Error("An Indian mobile number must start with 6, 7, 8, or 9."),
            );
          }
        }
        return Promise.resolve();
      },
    },
  ],

  orgName: () => [
    { required: true, message: "Organisation Name is required." },
    {
      pattern: PATTERNS.NO_ONLY_SPACES,
      message: "Organisation Name cannot be only whitespace.",
    },
    {
      min: LIMITS.ORG_NAME_MIN,
      message: `Organisation Name must be at least ${LIMITS.ORG_NAME_MIN} characters.`,
    },
    {
      max: LIMITS.ORG_NAME_MAX,
      message: `Organisation Name must not exceed ${LIMITS.ORG_NAME_MAX} characters.`,
    },
    {
      pattern: /^[a-zA-Z0-9\s]+$/,
      message: "Organisation Name can only contain alphabets, numbers, and spaces.",
    },
  ],

  orgSlug: () => [
    { required: true, message: "Organisation ID is required." },
    {
      max: LIMITS.SLUG_MAX,
      message: `Organisation ID must not exceed ${LIMITS.SLUG_MAX} characters.`,
    },
    {
      pattern: PATTERNS.SLUG,
      message: "Only lowercase letters, numbers, and hyphens are allowed.",
    },
  ],

  roleName: () => [
    { required: true, message: 'Role Name is required.' },
    { min: LIMITS.ROLE_NAME_MIN, message: `Role Name must be at least ${LIMITS.ROLE_NAME_MIN} characters.` },
    { max: LIMITS.ROLE_NAME_MAX, message: `Role Name must not exceed ${LIMITS.ROLE_NAME_MAX} characters.` },
    { pattern: PATTERNS.NO_ONLY_SPACES, message: 'Role Name cannot be only whitespace.' },
    {
    pattern: /^[a-zA-Z\s]+$/,
    message: 'Role name must not contain numbers or special characters',
  },
  ],

  departmentName: () => [
    { required: true, message: "Department Name is required." },
    {
      min: LIMITS.NAME_MIN,
      message: `Department Name must be at least ${LIMITS.NAME_MIN} characters.`,
    },
    {
      max: LIMITS.DEPARTMENT_NAME_MAX,
      message: `Department Name must not exceed ${LIMITS.DEPARTMENT_NAME_MAX} characters.`,
    },
    {
      pattern: PATTERNS.NO_ONLY_SPACES,
      message: "Department Name cannot be only whitespace.",
    },
    {
      // Reject emojis and pictographic symbols.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (/\p{Extended_Pictographic}/u.test(value)) {
          return Promise.reject(
            new Error("Department Name cannot contain emojis or pictographic symbols."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Must contain at least one letter — rejects existing bad data like
      // "$%$^$^uh" (mostly specials) is fine because it has letters, but
      // pure digits ("223363728282837") and pure specials ("@@@") get blocked.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (!/\p{L}/u.test(value)) {
          return Promise.reject(
            new Error("Department Name must contain at least one letter."),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  categoryName: () => [
    { required: true, message: "Category Name is required." },
    {
      min: LIMITS.NAME_MIN,
      message: `Category Name must be at least ${LIMITS.NAME_MIN} characters.`,
    },
    {
      max: LIMITS.CATEGORY_NAME_MAX,
      message: `Category Name must not exceed ${LIMITS.CATEGORY_NAME_MAX} characters.`,
    },
    {
      pattern: PATTERNS.NO_ONLY_SPACES,
      message: "Category Name cannot be only whitespace.",
    },
    {
      // Reject emojis and pictographic symbols so "📁 Docs" or "🎉Party" fail.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (/\p{Extended_Pictographic}/u.test(value)) {
          return Promise.reject(
            new Error("Category Name cannot contain emojis or pictographic symbols."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Must contain at least one letter — rejects digit-only inputs like
      // "12345" and punctuation-only inputs like "@@@" or "...".
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (!/\p{L}/u.test(value)) {
          return Promise.reject(
            new Error("Category Name must contain at least one letter."),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  folderName: () => [
    { required: true, message: "Folder Name is required." },
    {
      whitespace: true,
      message: "Folder Name cannot be only whitespace.",
    },
    {
      min: LIMITS.NAME_MIN,
      message: `Folder Name must be at least ${LIMITS.NAME_MIN} characters.`,
    },
    {
      max: LIMITS.CATEGORY_NAME_MAX,
      message: `Folder Name must not exceed ${LIMITS.CATEGORY_NAME_MAX} characters.`,
    },
    {
      // Reject emojis and pictographic symbols. \p{Extended_Pictographic}
      // covers the full Unicode emoji range (faces, hands, flags, party
      // poppers, etc.) without false-flagging letters or digits.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (/\p{Extended_Pictographic}/u.test(value)) {
          return Promise.reject(
            new Error("Folder Name cannot contain emojis or pictographic symbols."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Must contain at least one letter — rejects folder names made up
      // entirely of digits (e.g. "363636") or special characters (e.g.
      // "$&^$$#^"). The old letter-or-digit rule let numeric-only names
      // through, which the tester flagged as unreadable/meaningless.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (!/\p{L}/u.test(value)) {
          return Promise.reject(
            new Error("Folder Name must contain at least one letter."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Block characters that are illegal in Windows/macOS/Linux filesystems
      // and HTML-injection vectors. The same set Windows forbids in
      // filenames: < > : " / \ | ? * plus control characters.
      // eslint-disable-next-line no-control-regex
      pattern: /^[^<>:"/\\|?*\x00-\x1F]+$/,
      message: 'Folder Name cannot contain any of these characters: < > : " / \\ | ? *',
    },
  ],

  description: (maxLen = LIMITS.DESCRIPTION_MAX) => [
    {
      max: maxLen,
      message: `Description must not exceed ${maxLen} characters.`,
    },
  ],

  documentTitle: () => [
    { required: true, message: "Document Title is required." },
    {
      min: LIMITS.DOCUMENT_TITLE_MIN,
      message: `Document Title must be at least ${LIMITS.DOCUMENT_TITLE_MIN} characters.`,
    },
    {
      max: LIMITS.DOCUMENT_TITLE_MAX,
      message: `Document Title must not exceed ${LIMITS.DOCUMENT_TITLE_MAX} characters.`,
    },
    {
      pattern: PATTERNS.NO_ONLY_SPACES,
      message: "Document Title cannot be only whitespace.",
    },
    {
      // Reject emojis and pictographic symbols (faces, hands, flags, etc.).
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (/\p{Extended_Pictographic}/u.test(value)) {
          return Promise.reject(
            new Error("Document Title cannot contain emojis or pictographic symbols."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Must contain at least one letter — rejects titles made up entirely
      // of digits (e.g. "363636") or special characters (e.g. "$&^$$#^"),
      // both of which the previous letter-or-digit rule wrongly accepted.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (!/\p{L}/u.test(value)) {
          return Promise.reject(
            new Error("Document Title must contain at least one letter."),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  companyName: () => [
    { required: true, message: "Company Name is required." },
    {
      min: LIMITS.COMPANY_NAME_MIN,
      message: `Company Name must be at least ${LIMITS.COMPANY_NAME_MIN} characters.`,
    },
    {
      max: LIMITS.COMPANY_NAME_MAX,
      message: `Company Name must not exceed ${LIMITS.COMPANY_NAME_MAX} characters.`,
    },
    {
      pattern: PATTERNS.NO_ONLY_SPACES,
      message: "Company Name cannot be only whitespace.",
    },
    {
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (/\p{Extended_Pictographic}/u.test(value)) {
          return Promise.reject(
            new Error("Company Name cannot contain emojis or pictographic symbols."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Only letters, digits, spaces, and common corporate punctuation:
      // . , & - ' ( ). Rejects things like `@#$`, `<>`, or unicode oddities.
      pattern: /^[\p{L}\p{N}\s.,&'\-()]+$/u,
      message: "Company Name can only contain letters, numbers, spaces, and . , & - ' ( )",
    },
    {
      // Must contain at least one letter — blocks digit-only inputs like
      // "12345" or punctuation-only inputs like "..." from passing.
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (!/\p{L}/u.test(value)) {
          return Promise.reject(
            new Error("Company Name must contain at least one letter."),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  policyName: () => [
    { required: true, message: "Policy Name is required." },
    {
      min: LIMITS.POLICY_NAME_MIN,
      message: `Policy Name must be at least ${LIMITS.POLICY_NAME_MIN} characters.`,
    },
    {
      max: LIMITS.POLICY_NAME_MAX,
      message: `Policy Name must not exceed ${LIMITS.POLICY_NAME_MAX} characters.`,
    },
    {
      pattern: PATTERNS.NO_ONLY_SPACES,
      message: "Policy Name cannot be only whitespace.",
    },
    {
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (/\p{Extended_Pictographic}/u.test(value)) {
          return Promise.reject(
            new Error("Policy Name cannot contain emojis or pictographic symbols."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // Must contain at least one letter — reject inputs made up entirely of
      // digits and/or special characters (e.g. "12345", "###", "12@#").
      validator(_, value) {
        if (!value) return Promise.resolve();
        if (!/\p{L}/u.test(value)) {
          return Promise.reject(
            new Error("Policy Name must contain at least one letter."),
          );
        }
        return Promise.resolve();
      },
    },
    {
      // The first character (after trimming leading whitespace) must be an
      // uppercase letter. "anti-harassment policy" → reject with a clear
      // message telling the user to capitalise the first letter.
      validator(_, value) {
        if (!value) return Promise.resolve();
        const first = String(value).trimStart().charAt(0);
        if (!first) return Promise.resolve();
        // Only enforce the rule when the leading char IS a letter — if the
        // name starts with a digit or symbol, the "must contain a letter"
        // rule above catches that separately with its own message.
        if (/\p{L}/u.test(first) && first !== first.toUpperCase()) {
          return Promise.reject(
            new Error("The first letter of the Policy Name should be capitalised."),
          );
        }
        return Promise.resolve();
      },
    },
  ],

  documentDescription: () => [
    {
      max: LIMITS.DOCUMENT_DESC_MAX,
      message: `Description must not exceed ${LIMITS.DOCUMENT_DESC_MAX} characters.`,
    },
  ],

  comment: () => [
    { required: true, message: "Comment cannot be empty." },
    { min: LIMITS.COMMENT_MIN, message: "Comment is too short." },
    {
      max: LIMITS.COMMENT_MAX,
      message: `Comment must not exceed ${LIMITS.COMMENT_MAX} characters.`,
    },
  ],

  twoFACode: () => [
    { required: true, message: "Verification Code is required." },
    {
      // Single validator so the user sees ONE focused error at a time instead
      // of overlapping "exactly 6 digits" and "only digits" messages firing
      // together when length is short.
      validator: (_, value) => {
        if (!value) return Promise.resolve(); // handled by `required` above
        if (!/^\d+$/.test(value)) {
          return Promise.reject(new Error("Verification Code must contain only digits."));
        }
        if (value.length !== 6) {
          return Promise.reject(new Error("Verification Code must be exactly 6 digits."));
        }
        return Promise.resolve();
      },
    },
  ],

  selectRequired: (fieldName = "This field") => [
    { required: true, message: `Please select ${fieldName.toLowerCase()}.` },
  ],

  address: () => [
    {
      max: LIMITS.ADDRESS_MAX,
      message: `Address must not exceed ${LIMITS.ADDRESS_MAX} characters.`,
    },
  ],
};

// Plain (non-AntD-Form) validator for free-text name fields used in inline
// editors (e.g. Signature rename, Folder/Category quick-create) where wiring
// up a full Form.Item isn't practical. Returns an error string if invalid, or
// null if the value is acceptable. Keep this in sync with the rules.* helpers
// above so client + inline editors enforce the same policy.
export const validateName = (value, label = 'Name', { minLen = 2, maxLen = 50 } = {}) => {
  if (typeof value !== 'string') return `${label} is required.`;
  const trimmed = value.trim();
  if (!trimmed) return `${label} is required.`;
  if (trimmed.length < minLen) return `${label} must be at least ${minLen} characters.`;
  if (trimmed.length > maxLen) return `${label} must not exceed ${maxLen} characters.`;
  if (/\p{Extended_Pictographic}/u.test(trimmed)) {
    return `${label} cannot contain emojis or pictographic symbols.`;
  }
  if (!/[\p{L}\p{N}]/u.test(trimmed)) {
    return `${label} must contain at least one letter or number.`;
  }
  // eslint-disable-next-line no-control-regex
  if (/[<>:"/\\|?*\x00-\x1F]/.test(trimmed)) {
    return `${label} cannot contain any of these characters: < > : " / \\ | ? *`;
  }
  return null;
};

// ── User-Friendly Toast Messages ────────────────────────

export const toastMessages = {
  // Generic
  networkError:
    "Unable to connect to the server. Please check your internet connection.",
  unexpectedError: "Something went wrong. Please try again.",
  sessionExpired: "Your session has expired. Please log in again.",
  forbidden: "You don't have permission to perform this action.",
  notFound: "The requested resource was not found.",

  // Auth
  loginSuccess: "Welcome back! You have signed in successfully.",
  logoutSuccess: "You have been signed out.",
  passwordChanged: "Password changed successfully.",
  profileUpdated: "Profile updated successfully.",
  forgotPasswordSent: "Password reset link sent to your email.",
  invalidCredentials: "Invalid Email ID or Password. Please try again.",
  accountDeactivated:
    "Your account has been deactivated. Please contact your administrator.",

  // 2FA
  twoFASetupComplete: "Two-factor authentication is now enabled.",
  twoFAInvalidCode: "Invalid verification code. Please try again.",

  // Users
  userCreated:
    "User created successfully. Log in credentials have been sent to their email.",
  userUpdated: "User updated successfully.",
  userDeactivated: "User deactivated successfully.",
  credentialsResent: "Credentials resent successfully.",

  // Roles
  roleCreated: "Role created successfully.",
  roleUpdated: "Role updated successfully.",
  roleDeleted: "Role deleted successfully.",

  // Departments
  departmentCreated: "Department created successfully.",
  departmentUpdated: "Department updated successfully.",
  departmentDeleted: "Department deleted successfully.",

  // Categories
  categoryCreated: "Category created successfully.",
  categoryUpdated: "Category updated successfully.",
  categoryDeleted: "Category deleted successfully.",

  // Documents
  documentUploaded: "Document uploaded successfully.",
  documentUpdated: "Document updated successfully.",
  documentDeleted: "Document deleted successfully.",
  documentDownloading: "Download started...",

  // Signatures
  signatureUploaded: "Signature uploaded successfully.",
  signatureDeleted: "Signature deleted successfully.",
  signatureRequested: "Signature request sent successfully.",
  documentSigned: "Document signed successfully.",
  signatureDeclined: "Signature request declined successfully.",

  // Comments
  commentAdded: "Comment posted successfully.",
  commentUpdated: "Comment updated successfully.",
  commentDeleted: "Comment deleted successfully.",

  // Sharing
  shareLinkCreated:
    "Share link created successfully. Link copied to clipboard.",
  shareLinkDeleted: "Share link deleted successfully.",

  // Notifications
  notificationsCleared: "All notifications marked as read successfully.",

  // Organisations
  orgCreated: "Organisation created successfully.",
  orgUpdated: "Organisation updated successfully.",
  orgActivated: "Organisation activated successfully.",
  orgDeactivated: "Organisation deactivated successfully.",

  // Settings
  settingsUpdated: "Settings updated successfully.",

  // Folders
  folderCreated: "Folder created successfully.",
  folderUpdated: "Folder updated successfully.",
  folderDeleted: "Folder deleted successfully.",
};

/**
 * Extract a user-friendly error message from an API error response.
 * Falls back to a generic message if nothing is available.
 */
export const getErrorMessage = (
  error,
  fallback = toastMessages.unexpectedError,
) => {
  if (!error) return fallback;

  // Axios error response
  const response = error.response;
  if (response) {
    const data = response.data;
    // Joi-style validation responses: the top-level `message` is the generic
    // "Validation error" string and the actual reason lives in `errors[0]`.
    // Prefer the specific reason in that case so users can act on it instead
    // of seeing an empty "Validation error" toast.
    if (
      data?.message === 'Validation error' &&
      Array.isArray(data?.errors) &&
      data.errors.length > 0
    ) {
      return data.errors[0];
    }
    // Backend returned the generic "Validation error" but with no specific
    // reason attached — turn it into an actionable message so the user
    // isn't stuck staring at the empty phrase.
    if (data?.message === 'Validation error') {
      return 'Please review the form fields and try again.';
    }
    // API returns { message: "..." }
    if (data?.message) return data.message;
    // Some APIs return { errors: ["..."] }
    if (Array.isArray(data?.errors) && data.errors.length > 0)
      return data.errors[0];

    // HTTP status-based fallbacks
    switch (response.status) {
      case 400:
        return "Invalid request. Please check your input and try again.";
      case 401:
        return toastMessages.sessionExpired;
      case 403:
        return toastMessages.forbidden;
      case 404:
        return toastMessages.notFound;
      case 409:
        return "This item already exists. Please use a different name.";
      case 413:
        return "File is too large. Please upload a smaller file.";
      case 429:
        return "Too many requests. Please wait a moment and try again.";
      case 500:
        return "Server error. Please try again later.";
      default:
        return fallback;
    }
  }

  // Network error
  if (error.code === "ERR_NETWORK" || error.message === "Network Error") {
    return toastMessages.networkError;
  }

  return error.message || fallback;
};
