/** Old live-entry rows sometimes stored "(2 bis)" inside the rider name. */
export function publicLiveRiderName(name: string): string {
  const withoutOrder = name.replace(/^\s*(?:\(\s*\d+\s*bis\s*\)\s*(?:[-–—:·]\s*)?|\d+\s*bis(?:\s*[-–—:·]\s*|\s+))/i, '').trim();
  return withoutOrder || name;
}
