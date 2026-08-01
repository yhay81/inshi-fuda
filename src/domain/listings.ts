export const listingPurposes = ["factor", "support", "both"] as const;
export type ListingPurpose = (typeof listingPurposes)[number];

export const eventContexts = ["daily", "champions", "loh", "factor-run"] as const;
export type EventContext = (typeof eventContexts)[number];

export const distances = ["all", "sprint", "mile", "middle", "long", "dirt"] as const;
export type Distance = (typeof distances)[number];

export const strategies = ["all", "escape", "leader", "betweener", "chaser"] as const;
export type Strategy = (typeof strategies)[number];

export const blueFactors = ["none", "speed", "stamina", "power", "guts", "wisdom"] as const;
export type BlueFactor = (typeof blueFactors)[number];

export const redFactors = [
  "none",
  "turf",
  "dirt",
  "sprint",
  "mile",
  "middle",
  "long",
  "escape",
  "leader",
  "betweener",
  "chaser",
] as const;
export type RedFactor = (typeof redFactors)[number];

const sets = {
  blue: new Set<string>(blueFactors),
  distance: new Set<string>(distances),
  event: new Set<string>(eventContexts),
  purpose: new Set<string>(listingPurposes),
  red: new Set<string>(redFactors),
  strategy: new Set<string>(strategies),
};

export const isTrainerId = (value: string) => /^\d{9}$/u.test(value);
export const isListingPurpose = (value: string): value is ListingPurpose => sets.purpose.has(value);
export const isEventContext = (value: string): value is EventContext => sets.event.has(value);
export const isDistance = (value: string): value is Distance => sets.distance.has(value);
export const isStrategy = (value: string): value is Strategy => sets.strategy.has(value);
export const isBlueFactor = (value: string): value is BlueFactor => sets.blue.has(value);
export const isRedFactor = (value: string): value is RedFactor => sets.red.has(value);

export const daysRemaining = (expiresAt: number, now: number) =>
  Math.max(0, Math.ceil((expiresAt - now) / 86400));

export const extensionExpiry = (createdAt: number, now: number) =>
  Math.min(now + 7 * 86400, createdAt + 14 * 86400);
