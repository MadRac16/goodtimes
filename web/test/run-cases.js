// Runs the search-case list against a search function. Shared by the browser test page and Node tests.
export async function runSearchCases(search, data) {
  const results = [];
  for (const [q, name, state, parent] of [...data.cases, ...data.extra]) {
    const top = (await search(q)).slice(0, 3);
    const hit = top.find((r) => r.name === name && r.state === state);
    const gotParent = hit && hit.label.startsWith("Area of ") ? hit.label.slice(8) : null;
    const ok = Boolean(hit) && gotParent === parent;
    results.push({ q, ok, want: `${name}, ${state}${parent ? ` → ${parent}` : ""}`,
      got: top.map((r) => `${r.name} (${r.label}) → ${r.edition.name}${r.distanceKm != null ? ` ≈${r.distanceKm} km` : ""}`).join(" | "), spec: data.cases.some((c) => c[0] === q) });
  }
  const aur = (await search("Aurangabad")).slice(0, 3).filter((r) => r.name === "Aurangabad").map((r) => r.state);
  results.push({ q: "Aurangabad", ok: aur.includes("Maharashtra") && aur.includes("Bihar"), want: "2 results: Maharashtra + Bihar", got: aur.join(", "), spec: true });
  return results;
}
