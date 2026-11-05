export const TRENDING_LANGUAGES = [
  "JavaScript", "TypeScript", "Python", "Go", "Rust", "Java", "C", "C++", "C#", "PHP", "Ruby", "Kotlin", "Swift", "Dart", "Shell", "HTML", "CSS", "Lua", "Scala", "Zig",
] as const;

export type TrendingLanguage = (typeof TRENDING_LANGUAGES)[number];
export type TrendingLanguageFilter = "All" | TrendingLanguage;
export type TrendingPeriod = "week" | "month" | "popular";

export function isTrendingLanguage(value: string): value is TrendingLanguageFilter {
  return value === "All" || (TRENDING_LANGUAGES as readonly string[]).includes(value);
}
