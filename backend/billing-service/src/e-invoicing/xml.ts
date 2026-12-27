type Content = string | (string | null)[] | null;

/** One element, or null when it has nothing to say. */
export function element(
  name: string,
  content: Content,
  attributes: Record<string, string> = {},
): string | null {
  const inner = Array.isArray(content)
    ? content.filter(Boolean).join('')
    : content && escapeXml(content);

  if (!inner) {
    return null;
  }

  const written = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escapeXml(value)}"`)
    .join('');

  return `<${name}${written}>${inner}</${name}>`;
}

function escapeXml(value: string): string {
  return (
    value
      // XML has no way to write the other control characters.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      .trim()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}
