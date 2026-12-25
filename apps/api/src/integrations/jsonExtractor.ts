/**
 * Hardened JSON extraction & repair for diverse free/open LLM outputs
 * (strips `<think>...</think>` reasoning blocks, markdown code fences,
 * trailing commas, missing commas between adjacent objects/arrays, and a stray "" in an object).
 */
export function parseJsonClean(raw: string): unknown {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  const stripped = withoutThink
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const firstObj = stripped.indexOf('{');
  const firstArr = stripped.indexOf('[');
  const startObj = firstObj >= 0 && (firstArr < 0 || firstObj < firstArr);

  const startIdx = startObj ? firstObj : firstArr;
  const endIdx = startObj ? stripped.lastIndexOf('}') : stripped.lastIndexOf(']');
  const jsonSlice =
    startIdx >= 0 && endIdx > startIdx ? stripped.slice(startIdx, endIdx + 1) : stripped;

  const unwrap = (val: unknown) => (Array.isArray(val) && val.length === 1 ? val[0] : val);

  try {
    return unwrap(JSON.parse(jsonSlice));
  } catch {
    const repaired = jsonSlice
      .replace(/\}\s+\{/g, '},{')
      .replace(/\]\s+\[/g, '],[')
      .replace(/,\s*""\s*(?=[,}])/g, '')
      .replace(/,\s*([}\]])/g, '$1');
    return unwrap(JSON.parse(repaired));
  }
}
