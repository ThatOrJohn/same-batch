import { svg } from "./cascade-graph.js";

const families = [
  { name: "Salmonella", match: /^Salmonella\b/i, icon: "microbe", detail: "Serotype" },
  { name: "Listeria", match: /^Listeria\b/i, icon: "microbe", detail: "Specific pathogen" },
  { name: "Chemical or radiological", match: /^Cesium-137$/i, icon: "flask", detail: "Contaminant" },
];
const other = { name: "Other", icon: "other", detail: "Specific hazard" };
const icons = {
  microbe: "M6 6a3 3 0 0 1 4.2 0l3.8 3.8a3 3 0 0 1-4.2 4.2L6 10.2A3 3 0 0 1 6 6ZM6 6 4 4m6 2 1-2m3 6 2-1m-2 5 2 2m-6-2-1 2m-3-6-2 1m4-3h.01m4 4h.01",
  flask: "M7 3h6m-5 0v6l-4 6a1.3 1.3 0 0 0 1 2h10a1.3 1.3 0 0 0 1-2l-4-6V3M6 12h8",
  other: "M10 8v3m0 3h.01M10 3l8 14H2Z",
};

function reasons(hazard) {
  // Cascade metadata may name two hazards. Keep the source wording as the badge.
  return (hazard || "Reason not stated").split(/\s+and\s+(?=Salmonella\b|Listeria\b)/i).map(label => ({
    label,
    family: families.find(family => family.match.test(label)) ?? other,
  }));
}

function icon(name) {
  const mark = svg("svg", { viewBox: "0 0 20 20", "aria-hidden": "true", focusable: "false" });
  mark.append(svg("path", { d: icons[name], fill: "none", stroke: "currentColor", "stroke-width": "1.5",
    "stroke-linecap": "round", "stroke-linejoin": "round" }));
  return mark;
}

export function reasonBadge(hazard, h) {
  const tags = reasons(hazard);
  return h("span", { class: "reason-badge" }, icon(tags[0].family.icon), hazard || tags[0].label);
}

export function setupRecallReasons({ cascades, choose, announcement, date, h, link, current = () => null, onOpen = () => {} }) {
  const get = id => document.getElementById(id);
  const opener = get("browse-reasons"), panel = get("reason-panel"), close = get("reason-close");
  const filters = get("reason-families"), detail = get("reason-detail");
  const detailLabel = get("reason-detail-label"), results = get("reason-results"), count = get("reason-count");
  const more = get("reason-more");
  const entries = cascades.map(cascade => ({ cascade, tags: reasons(cascade.hazard) }));
  const pageSize = 6;
  let limit = pageSize;
  let family = null;

  function render() {
    const matches = entries.filter(({ tags }) => !family ||
      tags.some(tag => tag.family === family && (!detail.value || tag.label === detail.value)));
    const page = matches.slice(0, limit);
    more.hidden = page.length === matches.length;
    const shown = more.hidden ? matches.length : `Showing ${page.length} of ${matches.length}`;
    count.textContent = `${shown} ${matches.length === 1 ? "cascade" : "cascades"} in Same Batch · latest notice first`;
    results.replaceChildren(...page.map(({ cascade: c }) => h("li", { class: "reason-result", "aria-current": c.id === current() ? "true" : null },
      reasonBadge(c.hazard, h), h("h3", {}, c.label),
      h("p", { class: "small muted" }, announcement(c) ? `Latest notice ${date(announcement(c))} · ` : "",
        `${c.recalls} linked ${c.recalls === 1 ? "recall" : "recalls"}`),
      h("div", { class: "reason-actions" },
        h("button", { type: "button", class: "quiet", "aria-label": `Explore cascade for ${c.label}`, onclick: () => {
          setOpen(false);
          choose(c.id);
        } }, c.id === current() ? "Showing now · view again →" : "Explore cascade →"), link(c.source, "FDA source ↗")))));
  }

  const buttons = new Map();
  const groups = [null, ...[...families, other].filter(group =>
    entries.some(({ tags }) => tags.some(tag => tag.family === group)))];
  for (const group of groups) {
    const button = h("button", { type: "button", class: "quiet", "aria-pressed": String(group === family), onclick: () => {
      family = group;
      for (const [key, control] of buttons) control.setAttribute("aria-pressed", String(key === family));
      const labels = [...new Set(entries.flatMap(({ tags }) => tags.filter(tag => tag.family === group)
        .map(tag => tag.label)))].sort((a, b) => a.localeCompare(b));
      detailLabel.hidden = labels.length < 2;
      if (group) get("reason-detail-name").textContent = group.detail;
      detail.replaceChildren(h("option", { value: "" }, "All"),
        ...labels.map(label => h("option", { value: label }, label === "Salmonella" ? "Serotype unspecified" : label)));
      detail.value = "";
      resetResults();
    } }, group ? [icon(group.icon), group.name] : "All reasons",
      h("span", { class: "reason-n" }, String(entries.filter(({ tags }) => !group || tags.some(tag => tag.family === group)).length)));
    buttons.set(group, button);
    filters.append(button);
  }

  function setOpen(open) {
    panel.hidden = !open;
    opener.setAttribute("aria-expanded", String(open));
  }
  function dismiss() {
    setOpen(false);
    opener.focus();
  }
  opener.disabled = !entries.length;
  opener.addEventListener("click", () => {
    setOpen(panel.hidden);
    if (!panel.hidden) { onOpen(); resetResults(); buttons.get(family).focus(); }
  });
  close.addEventListener("click", dismiss);
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
    }
  });
  function resetResults() {
    limit = pageSize;
    render();
  }
  detail.addEventListener("change", resetResults);
  more.addEventListener("click", () => {
    const firstNew = limit;
    limit += pageSize;
    render();
    results.children[firstNew]?.querySelector("button").focus();
  });
  resetResults();
  return () => setOpen(false);
}
