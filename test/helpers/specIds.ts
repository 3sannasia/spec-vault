/** IDs a spec lists as replaced, in lines like "- SB-09, replaced by DEL-02". */
export function retiredIds(text: string): Set<string> {
  return new Set(
    [...text.matchAll(/^- ([A-Z]+-\d{2}), replaced by/gm)].map((m) => m[1]),
  );
}
