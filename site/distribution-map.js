import { svg } from "./cascade-graph.js";

export function listedStates(raw, stateNames) {
  // Map clear lists only. Free-form geography stays in the source evidence.
  if (/\b(?:except|not|excluding|never|no longer)\b/i.test(raw)) return [];
  const text = raw.trim().replace(/[.;]+$/, "").replace(/\s+only$/i, "");
  const list = (text.match(/(?:following (?:U\.S\. )?states:\s*|\b(?:distributed|locations) in\s+)([^:]+)$/i)?.[1] ?? text);
  const parts = list.replace(/,?\s+(?:and|&)\s+/gi, ",").split(/\s*,\s*/);
  const codes = parts.map(part => stateNames.get(part) ?? (part.length > 2 ? stateNames.get(part.toLowerCase()) : null));
  return codes.every(Boolean) ? [...new Set(codes)] : [];
}

export function setupDistributionMap({ h, link }) {
  const panel = document.getElementById("distribution");
  const chart = document.getElementById("distribution-plot");
  const controls = panel.querySelector(".distribution-controls");
  const picker = document.getElementById("distribution-state");
  const locate = document.getElementById("distribution-locate");
  const locationMessage = document.getElementById("distribution-location");
  const summary = document.getElementById("distribution-summary");
  const matches = document.getElementById("distribution-matches");
  const title = document.getElementById("distribution-scope");
  const stateNames = new Map();
  const paths = new Map();
  let assets, evidence, state = "", notices = [];
  // Fetch geometry near the viewport so it does not compete with the recall graph.
  const visibility = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(entries => {
      if (!panel.hidden && entries.some(entry => entry.isIntersecting)) {
        visibility.unobserve(panel);
        load();
      }
    }, { rootMargin: "120px" })
    : null;

  function fetchJson(url) {
    return fetch(url).then(response => {
      if (!response.ok) throw new Error(url);
      return response.json();
    });
  }

  function loadAssets() {
    return Promise.all([fetchJson("./data/us-states.json"), fetchJson("./data/distribution.json")])
      .then(([states, reviewed]) => {
        evidence = reviewed;
        for (const item of states.sort((a, b) => a.name.localeCompare(b.name))) {
          stateNames.set(item.code, item.code);
          stateNames.set(item.name.toLowerCase(), item.code);
          picker.append(h("option", { value: item.code }, item.name));
          const path = svg("path", { d: item.shape, "data-state": item.code });
          path.append(svg("title", {}, item.name));
          path.addEventListener("click", () => chooseState(state === item.code ? "" : item.code));
          chart.append(path);
          paths.set(item.code, { ...item, path });
        }
      });
  }

  function load() {
    assets ??= loadAssets().then(render).catch(() => {
      assets = null;
      summary.textContent = "The distribution map could not load.";
    });
  }

  function getRecords(notice) {
    const slug = notice.source?.split("/").at(-1);
    const reviewed = evidence[slug];
    if (reviewed) return [{ ...reviewed, source: notice.source }];
    const unique = new Map();
    for (const report of notice.reports ?? []) {
      if ((report.status && report.status !== "documented") ||
        !report.distribution || unique.has(report.distribution)) continue;
      unique.set(report.distribution, {
        states: listedStates(report.distribution, stateNames),
        scope: report.distribution,
        source: report.source
      });
    }
    return [...unique.values()];
  }

  function render() {
    if (!evidence || panel.hidden) return;
    const records = notices.map(notice => ({ notice, entries: getRecords(notice) }));
    const allStates = new Set(records.flatMap(r => r.entries.flatMap(entry => entry.states)));
    const wasHidden = controls.hidden;
    controls.hidden = !allStates.size;
    picker.disabled = controls.hidden;
    if (controls.hidden) {
      state = "";
      picker.value = "";
    }
    if (controls.hidden || wasHidden) resetLocation();
    const shown = records.filter(r => !state || r.entries.some(entry => entry.states.includes(state)));
    for (const [code, item] of paths) {
      item.path.classList.toggle("reported", allStates.has(code));
      item.path.classList.toggle("chosen", state === code);
    }
    // Put the selected boundary above its neighbors, which share the same outline.
    if (state) chart.append(paths.get(state).path);
    panel.classList.toggle("no-states", !allStates.size);
    const missing = records.filter(r => !r.entries.some(entry => entry.states.length)).length;
    summary.textContent = allStates.size
      ? `${allStates.size} state${allStates.size === 1 ? "" : "s"} explicitly listed${missing ? ` · ${missing} notice${missing === 1 ? "" : "s"} without mapped states` : ""}`
      : "No explicit state list available for this selection.";
    const stateName = paths.get(state)?.name;
    const cards = shown.map(({ notice, entries }) => {
      const displayed = state ? entries.filter(entry => entry.states.includes(state)) : entries;
      const sources = displayed.map(entry => h("p", {}, entry.scope, " ", link(entry.source, "Source ↗")));
      if (!sources.length) sources.push(h("p", { class: "muted" },
        "Distribution states unavailable. ", link(notice.source, "Company notice ↗")));
      return h("div", { class: "distribution-notice" }, h("strong", {}, notice.firm || notice.title || "Company notice"), sources);
    });
    if (state && !cards.length) cards.push(h("p", { class: "muted" },
      `${stateName} is absent from the mapped distribution lists.`));
    matches.replaceChildren(...cards);
  }

  let locationRequest = 0;
  function resetLocation() {
    locationRequest++;
    locate.disabled = controls.hidden || !navigator.geolocation;
    locationMessage.textContent = "";
  }

  function chooseState(code) {
    if (panel.hidden || controls.hidden) return;
    resetLocation();
    state = code;
    picker.value = code;
    render();
  }

  picker.addEventListener("change", () => chooseState(picker.value));
  locate.addEventListener("click", () => {
    const request = ++locationRequest;
    locate.disabled = true;
    locationMessage.textContent = "Finding your state…";
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (request !== locationRequest) return;
      const context = document.createElement("canvas").getContext("2d");
      const match = context && [...paths.values()].find(item => context.isPointInPath(
        new Path2D(item.boundary), coords.longitude, coords.latitude, "evenodd"));
      if (match) {
        chooseState(match.code);
        locationMessage.textContent = `Selected ${match.name} from your browser location.`;
      } else {
        locate.disabled = false;
        locationMessage.textContent = "Your location did not match a mapped U.S. state. You can choose a state.";
      }
    }, () => {
      if (request !== locationRequest) return;
      locate.disabled = false;
      locationMessage.textContent = "Location unavailable. You can choose a state.";
    }, { timeout: 8000 });
  });

  return (scope, rows) => {
    panel.hidden = !rows?.length;
    if (panel.hidden) {
      visibility?.unobserve(panel);
      resetLocation();
      return;
    }
    title.textContent = scope;
    notices = rows;
    if (evidence) render();
    else if (!assets) {
      summary.textContent = "Loading distribution data…";
      if (visibility) visibility.observe(panel);
      else load();
    }
  };
}
