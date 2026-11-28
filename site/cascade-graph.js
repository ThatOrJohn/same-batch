export function svg(tag, attrs, value) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val);
  if (value) el.textContent = value;
  return el;
}

export function renderCascadeGraph(plot, nodes, compact, onSelect) {
  const width = compact ? 360 : 760;
  const labelWidth = compact ? 155 : 166;
  const center = labelWidth / 2;
  const symbolY = 16;
  const nodeHeight = 56;
  const rowHeight = compact ? 58 : 56;
  const productColumns = compact ? [193] : [391, 582];
  const companyX = compact ? 12 : 202;
  const cascadeX = compact ? (width - labelWidth) / 2 : 13;
  const stagger = 15;
  let nextBranch = compact ? 84 : 39;
  let branchTop, productIndex;
  for (const node of nodes.slice(1)) {
    if (node.hidden) continue;
    if (node.kind === "recall") {
      branchTop = nextBranch;
      productIndex = 0;
      const shown = node.collapsed ? 0 : node.productCount;
      const rows = Math.max(1, Math.ceil(shown / productColumns.length));
      node.x = companyX;
      node.y = branchTop + (rows - 1) * rowHeight / 2;
      nextBranch += rows * rowHeight;
    } else {
      const column = productIndex % productColumns.length;
      node.x = productColumns[column];
      node.y = branchTop + Math.floor(productIndex / productColumns.length) * rowHeight + column * stagger;
      productIndex++;
    }
  }
  const height = Math.max(nextBranch + (compact ? 8 : stagger + 4), 215);
  nodes[0].x = cascadeX;
  nodes[0].y = compact ? 12 : Math.min((height - nodeHeight) / 2, 180);
  plot.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const lines = svg("g", { "aria-hidden": "true" });
  const marks = svg("g", {});
  plot.replaceChildren(lines, marks);
  if (!compact) {
    const headings = svg("g", { class: "cascade-headings", "aria-hidden": "true" });
    const productsX = (productColumns[0] + productColumns[1]) / 2;
    for (const [label, x] of [["Cascade", cascadeX], ["Company notices", companyX], ["Recalled products", productsX]]) {
      headings.append(svg("text", { x: x + center, y: 21, "text-anchor": "middle" }, label));
    }
    plot.prepend(headings);
  }

  function updateLine(node) {
    if (!node.line) return;
    const parent = nodes[node.parent];
    const x1 = parent.x + center, x2 = node.x + center;
    const y1 = parent.y + symbolY, y2 = node.y + symbolY;
    if (compact && node.parent === 0) {
      node.line.setAttribute("d", `M${x1} ${y1} H17 V${y2} H${x2}`);
    } else {
      const mid = (x1 + x2) / 2;
      node.line.setAttribute("d", `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
    }
  }

  function drawLabel(node, group) {
    const text = svg("text", { class: "cascade-label", "aria-hidden": "true", "text-anchor": "middle" });
    const name = svg("tspan", { x: center, y: 39 });
    text.append(name);
    group.append(text);
    const maxWidth = labelWidth - 8;
    let first = "", rest = node.title.trim();
    for (const word of rest.split(/\s+/)) {
      const next = first ? `${first} ${word}` : word;
      name.textContent = next;
      if (name.getComputedTextLength() > maxWidth) break;
      first = next;
    }
    if (first) rest = rest.slice(first.length).trim();
    if (first && rest) {
      name.textContent = first;
      const second = svg("tspan", { x: center, y: 53 });
      text.append(second);
      second.textContent = rest;
      while (second.getComputedTextLength() > maxWidth && rest.length > 1) {
        rest = rest.slice(0, -1);
        second.textContent = rest.trimEnd() + "…";
      }
    } else {
      name.textContent = first || rest;
      while (name.getComputedTextLength() > maxWidth && rest.length > 1) {
        rest = rest.slice(0, -1);
        name.textContent = rest.trimEnd() + "…";
      }
    }
  }

  nodes.forEach((node, index) => {
    if (node.hidden) return;
    if (node.parent !== null) {
      const relationship = node.kind === "recall" ? "cascade-notice" : "notice-product";
      node.line = svg("path", { class: `map-edge ${relationship}` });
      lines.append(node.line);
      updateLine(node);
    }
    const role = index === 0 ? "Cascade" : node.kind === "recall" ? "Company notice" : "Product";
    const group = node.group = svg("g", {
      class: `cascade-node ${node.kind}${node.featured ? " featured" : ""}`,
      transform: `translate(${node.x} ${node.y})`
    });
    const mark = svg("g", { transform: `translate(${center} ${symbolY})` });
    const featuredRing = node.featured ? svg("circle", { r: 12, class: "featured-ring" }) : null;
    mark.append(svg("circle", { r: 15, class: "selection-ring" }));
    if (featuredRing) mark.append(featuredRing);
    if (node.kind === "recall") {
      mark.append(svg("path", { d: "M0 -10 L10 0 L0 10 L-10 0 Z", class: "node-symbol" }));
    } else {
      mark.append(svg("circle", { r: node.kind === "origin" ? 10 : 6, class: "node-symbol" }));
      if (node.kind === "origin") mark.append(svg("circle", { r: 3, class: "origin-center" }));
    }
    group.append(svg("title", {}, `${role} · ${node.title}`),
      svg("circle", { cx: center, cy: symbolY, r: compact ? 22 : 17, class: "node-hit" }), mark);
    marks.append(group);
    drawLabel(node, group);
    if (compact && node.kind === "recall" && node.productCount) {
      // Small screens fold each notice's products; the badge is the toggle.
      group.append(svg("text", { class: "cascade-fold", x: center + 17, y: symbolY + 4, "aria-hidden": "true" },
        `${node.collapsed ? "▸" : "▾"} ${node.productCount} product${node.productCount === 1 ? "" : "s"}`));
    }

    const graphPoint = event => new DOMPoint(event.clientX, event.clientY).matrixTransform(plot.getScreenCTM().inverse());
    let drag, suppressClick = false;
    group.addEventListener("pointerdown", event => {
      // Touch scrolls the page; only a mouse or pen rearranges nodes.
      if (!event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
      suppressClick = false;
      const start = graphPoint(event);
      drag = { id: event.pointerId, start, x: node.x, y: node.y, moved: false };
      group.setPointerCapture(event.pointerId);
    });
    group.addEventListener("pointermove", event => {
      if (!drag || event.pointerId !== drag.id) return;
      const point = graphPoint(event);
      const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      group.classList.add("dragging");
      node.x = Math.max(4, Math.min(width - labelWidth - 4, drag.x + dx));
      node.y = Math.max(4, Math.min(height - nodeHeight - 4, drag.y + dy));
      group.setAttribute("transform", `translate(${node.x} ${node.y})`);
      updateLine(node);
      nodes.filter(child => child.parent === index).forEach(updateLine);
    });
    group.addEventListener("pointerup", event => {
      if (drag?.id === event.pointerId) suppressClick = drag.moved;
    });
    group.addEventListener("click", () => {
      if (!suppressClick) onSelect(index);
      suppressClick = false;
    });
    group.addEventListener("lostpointercapture", () => {
      drag = null;
      group.classList.remove("dragging");
    });
  });
}
