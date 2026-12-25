/** Practice texts mark the letters that matter with braces: "{th}ink". */
export const plainText = (marked: string): string => marked.replace(/[{}]/g, '');

export const markedParts = (marked: string): Array<{ text: string; hot: boolean }> =>
  marked
    .split(/(\{[^}]*\})/)
    .filter(Boolean)
    .map((part) => ({ text: plainText(part), hot: part.startsWith('{') }));
