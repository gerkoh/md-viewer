const MARKDOWN_EXT_RE = /\.(md|markdown|mdown|mkd)$/i;

export function toDocLabel(name) {
  if (typeof name !== "string") return "";
  return name.replace(MARKDOWN_EXT_RE, "");
}
