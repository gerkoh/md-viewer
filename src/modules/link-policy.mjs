export function classifyLinkHref(href) {
  const raw = typeof href === "string" ? href.trim() : "";
  if (raw.startsWith("#")) return "anchor";
  return "external";
}
