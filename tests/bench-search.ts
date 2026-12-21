type RecordRow = { title: string; content: string };

const corpusSize = 10_000;
const corpus: RecordRow[] = Array.from({ length: corpusSize }, (_, index) => ({
  title: `Synthetic workspace note ${index}`,
  content: `Synthetic non-production sample ${index} includes planning, delivery, and team coordination. ${
    index % 97 === 0 ? "Meridian launch readiness and partner review." : ""
  }`,
}));
const query = "launch readiness partner";

function search(records: readonly RecordRow[], terms: readonly string[]) {
  return records.filter((row) => {
    const haystack = `${row.title} ${row.content}`.toLowerCase();
    return terms.some((term) => haystack.includes(term));
  });
}

const terms = query.toLowerCase().split(/\s+/);
const samples: number[] = [];
let resultCount = 0;
for (let run = 0; run < 7; run += 1) {
  const started = performance.now();
  resultCount = search(corpus, terms).length;
  samples.push(performance.now() - started);
}
samples.sort((a, b) => a - b);
console.info("NON-PRODUCTION synthetic local benchmark");
console.info(
  JSON.stringify(
    {
      corpusSize,
      query,
      resultCount,
      medianMs: Number(samples[Math.floor(samples.length / 2)].toFixed(2)),
    },
    null,
    2,
  ),
);
