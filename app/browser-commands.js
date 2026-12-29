const { withoutCommandPrefix, spoken } = require("./languages");
const { browserURL } = require("./browser");

function browserCommand(input) {
  if (typeof input !== "string") return undefined;
  const raw = withoutCommandPrefix(input.trim());
  if (!raw) return undefined;

  // Require explicit search engine or browser target so phrases like "search my emails" go to the AI.
  const searchMatch = /^search\s+(?:on\s+)?(google|bing|duckduckgo|ddg)(?:\s+in\s+(chrome|edge|embedded|lazy))?(?:\s+for)?\s+(.+)$/i.exec(raw)
    || /^search\s+in\s+(chrome|edge|embedded|lazy)(?:\s+for)?\s+(.+)$/i.exec(raw);
  if (searchMatch) {
    const hasEngine = searchMatch.length === 4;
    const rawQuery = hasEngine ? searchMatch[3] : searchMatch[2];
    const query = rawQuery.trim().replace(/[.!?]+$/, "");
    if (!query) return { action: "invalid" };
    return {
      action: "search",
      query,
      searchEngine: hasEngine ? searchMatch[1].toLowerCase() : "google",
      ...(hasEngine && searchMatch[2]
        ? { engine: searchMatch[2].toLowerCase() }
        : !hasEngine
          ? { engine: searchMatch[1].toLowerCase() }
          : {}),
    };
  }

  if (!/^(?:(?:open|close)\s+)?browser\b/i.test(raw)) return undefined;

  const s = spoken(raw);
  if (s === "close browser") return { action: "close" };
  if (s === "open browser") return undefined; // lets OS open default browser

  const openMatch = /^open\s+browser\s+(\S+?)(?:,\s*please)?[.!]?$/i.exec(raw);
  if (openMatch) {
    const url = browserURL(openMatch[1]);
    return url ? { action: "open", url } : { action: "invalid" };
  }

  const clickRefMatch = /^browser\s+click\s+(e\d+)$/i.exec(raw);
  if (clickRefMatch) return { action: "click_ref", ref: clickRefMatch[1].toLowerCase() };

  const typeRefMatch = /^browser\s+type\s+(e\d+)\s*=\s?([\s\S]+)$/i.exec(raw);
  if (typeRefMatch) {
    const text = typeRefMatch[2].trim();
    if (!text || text.length > 5000 || /[\0\r]/.test(text)) return { action: "invalid" };
    return { action: "type_ref", ref: typeRefMatch[1].toLowerCase(), text };
  }

  const clickNameMatch = /^browser\s+(?:in\s+([^>]+)>\s*)?click\s+(.+)$/i.exec(raw);
  if (clickNameMatch) {
    return {
      action: "click",
      name: clickNameMatch[2].trim(),
      ...(clickNameMatch[1] ? { scope: clickNameMatch[1].trim() } : {}),
    };
  }

  const typeMatch = /^browser\s+(?:in\s+([^>]+)>\s*)?type\s+([^=]+)=\s?([\s\S]+)$/i.exec(raw);
  if (typeMatch) {
    const text = typeMatch[3].trim();
    if (!text || text.length > 5000 || /[\0\r]/.test(text)) return { action: "invalid" };
    return {
      action: "type",
      name: typeMatch[2].trim(),
      text,
      ...(typeMatch[1] ? { scope: typeMatch[1].trim() } : {}),
    };
  }

  return { action: "invalid" };
}

function browserMessage(code) {
  const map = {
    missing: "Couldn’t find that control on the page.",
    ambiguous: "More than one control matches that name.",
    changed: "The page changed before Lazy acted. Try again.",
    stale_ref: "The page updated. Taking a fresh look.",
    unconfirmed: "Lazy couldn’t confirm that change took effect.",
    refused: "That action isn’t allowed in Lazy Browser.",
    load: "Couldn’t load that webpage.",
    cancelled: "Cancelled.",
  };
  return map[code] || "Browser action failed.";
}

function browserProposal(control = {}) {
  return {
    title: control.name ? `Use “${control.name}”?` : "Browser action",
    details: control.href || control.text || "",
    picture: control.picture || null,
    hand: !!control.hand,
    yes: "Allow",
    no: "Cancel",
  };
}

module.exports = { browserCommand, browserMessage, browserProposal };
