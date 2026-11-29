function normalizeSortValue(value) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function getSortPreference(query, enabled, discoveryLabel, additionalDiscoveryLabel) {
  const value = normalizeSortValue(query);
  if (value === "enabled" || value === "disabled") {
    return { column: "Status", matches: (name) => enabled.has(name) === (value === "enabled") };
  }
  if (value === "auto" || value === "pi built-in" || value === additionalDiscoveryLabel) {
    return { column: "Discovery", matches: (name) => normalizeSortValue(discoveryLabel(name)) === value };
  }
  return undefined;
}

export function filterResources(resources, presentation, query, preference, fuzzyFilter) {
  if (!query.trim()) return [...resources];
  if (preference) {
    return [...resources].sort((a, b) => Number(preference.matches(b)) - Number(preference.matches(a)));
  }
  let remaining = resources.map((name) => {
    const item = presentation.get(name);
    return {
      name,
      fields: [[name, item?.label].filter(Boolean).join(" "), item?.discovery, item?.description],
    };
  });
  const ranked = [];
  // Cumulative fields preserve queries whose terms span name, source, and description.
  for (let fieldCount = 1; fieldCount <= 3; fieldCount++) {
    const matches = fuzzyFilter(remaining, query, (item) => item.fields.slice(0, fieldCount).filter(Boolean).join(" "));
    const matchedNames = new Set(matches.map((item) => item.name));
    ranked.push(...matchedNames);
    remaining = remaining.filter((item) => !matchedNames.has(item.name));
  }
  return ranked;
}
