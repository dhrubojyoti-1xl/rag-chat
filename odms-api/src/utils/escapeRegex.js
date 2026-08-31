/**
 * Escape regex metacharacters in user-supplied search text.
 *
 * Prisma's MongoDB connector compiles `contains`/`startsWith`/`endsWith`
 * into a `$regexMatch` and does NOT escape the value, so input like an email
 * with a `+` ("name+2@gmail.com") becomes the regex `.*name+2.*` where `2+`
 * is a quantifier — it can never match the literal `+`. Escaping makes the
 * term match literally. Safe to apply to every `contains` that filters on
 * raw user input.
 */
export const escapeRegex = (str) =>
  String(str ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default escapeRegex;
