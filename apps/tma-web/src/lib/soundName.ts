/** "/θ/ (voiceless th)" next to a large /θ/ would say the symbol twice, so only the name is kept. */
export function soundName(title: string): string {
  const name = title.replace(/^\/[^/]+\/ \((.+)\)$/, '$1');
  return name.charAt(0).toUpperCase() + name.slice(1);
}
