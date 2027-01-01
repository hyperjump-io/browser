/**
 * Part of a URL, decoded, or `undefined` if it isn't percent-encoded, like
 * `/a%`
 *
 * @type (encoded: string) => string | undefined
 */
export const percentDecoded = (encoded) => {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
};
