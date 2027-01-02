const IMAGE_URL_PATTERN =
  /https?:\/\/[a-zA-Z0-9.-]*alicdn\.com\/[^\s"'<>()]+/g

/**
 * Removes tags that shouldn't be imported into a product description.
 */
export function sanitizeDescription(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe\s*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
}

/**
 * The unique alicdn image URLs embedded in a description, in order.
 */
export function extractDescriptionImageUrls(html: string): string[] {
  const matches = html.match(IMAGE_URL_PATTERN) ?? []
  return [...new Set(matches.map((url) => url.replace(/&amp;/g, "&")))]
}

/**
 * Rewrites the description with a URL map (1688 image URL → uploaded file
 * service URL). URLs without an entry are left as-is.
 */
export function replaceDescriptionImages(
  html: string,
  urlMap: Map<string, string>
): string {
  let rewritten = html
  for (const [original, uploaded] of urlMap) {
    // Also match the HTML-escaped form of the URL
    const escaped = original.replace(/&/g, "&amp;")
    rewritten = rewritten.split(original).join(uploaded)
    if (escaped !== original) {
      rewritten = rewritten.split(escaped).join(uploaded)
    }
  }
  return rewritten
}
