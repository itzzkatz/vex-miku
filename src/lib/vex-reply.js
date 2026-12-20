export function vexReply(text) {
  return `root = VexReply(${JSON.stringify(String(text ?? ""))})`;
}

export function enemySpotsReply(spots, callout) {
  if (!Array.isArray(spots) || spots.length === 0) return null;
  const items = spots.slice(0, 3).map((spot) => ({
    agent: typeof spot?.agent === "string" && spot.agent.trim() ? spot.agent.trim() : "Unknown agent",
    location: typeof spot?.location === "string" && spot.location.trim() ? spot.location.trim() : "location unclear",
  }));
  const statements = items.map((spot, index) => `spot${index} = EnemySpot(${JSON.stringify(spot.agent)}, ${JSON.stringify(spot.location)})`);
  return [
    `root = EnemySpots([${items.map((_, index) => `spot${index}`).join(", ")}], ${JSON.stringify(String(callout ?? ""))})`,
    ...statements,
  ].join("\n");
}
