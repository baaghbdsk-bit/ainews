// PostgREST puts filters in the URL. Bound encoded length as well as row count.
export function slugBatches(slugs: string[], limit = 60, bytes = 5400) {
  const batches: string[][] = [];
  let size = 0;
  for (const slug of new Set(slugs)) {
    const length = encodeURIComponent(slug).length + 12;
    if (length > bytes) throw new Error('Invalid story identifier');
    if (!batches.length || batches[batches.length - 1].length >= limit || size + length > bytes) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(slug);
    size += length;
  }
  return batches;
}

export async function loadLibrary<T extends { slug: string; date: string }>(
  slugs: string[], read: (batch: string[]) => Promise<T[]>,
) {
  const rows: T[] = [];
  for (const batch of slugBatches(slugs, 200, 32000)) {
    const page = await read(batch);
    if (!Array.isArray(page) || page.some(row => !batch.includes(row.slug) || typeof row.date !== 'string')) {
      throw new Error('Incomplete saved stories response');
    }
    rows.push(...page);
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

export async function bookmarkPages(
  read: (after: string | null) => Promise<{ story_slug: string }[]>,
) {
  const slugs = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const rows = await read(after);
    if (!rows.length) return [...slugs];
    for (const row of rows) {
      if (!row.story_slug || slugs.has(row.story_slug)) throw new Error('Inconsistent bookmark page');
      slugs.add(row.story_slug);
      after = row.story_slug;
    }
  }
}
