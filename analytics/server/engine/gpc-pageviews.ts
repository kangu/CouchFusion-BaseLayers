import type { EngineConfig } from "./config";
import { collectRange, upsertDoc } from "./couch";
import { mainDb } from "./storage";
import { localDay } from "./time";
import type { SiteDoc } from "./types";

// Separate from raw traffic and rebuilt rollups. A counter has no path, visitor
// identifier, client metadata or individual timestamps, even transiently.
type Counter = { _id: string; pageviews: number };
const counterId = (site: SiteDoc, day: string) => `gpc:${site.id}:${day}`;

// Batch requests arriving during a write. Each request waits only for its own
// batch, even under continuous traffic. upsertDoc handles other processes.
const writers = new Map<string, { pending: number; done: Promise<void> }>();

export async function countGpcPageview(config: EngineConfig, site: SiteDoc, now: number) {
  const db = mainDb(config);
  const id = counterId(site, localDay(now, site.timezone));
  const key = `${db}/${id}`;
  const current = writers.get(key);
  if (current?.pending) {
    current.pending++;
    return current.done;
  }
  const writer = { pending: 1, done: Promise.resolve() };
  writer.done = (async () => {
    try {
      // An earlier batch reports its own failure to the requests it covers.
      await current?.done.catch(() => {});
      const increment = writer.pending;
      writer.pending = 0;
      await upsertDoc<Counter>(db, id, doc => ({ _id: id, pageviews: (doc?.pageviews ?? 0) + increment }));
    } finally {
      if (writers.get(key) === writer) writers.delete(key);
    }
  })();
  writers.set(key, writer);
  return writer.done;
}

/** Counts are only meaningful for whole site-local days and all traffic. */
export async function gpcPageviews(config: EngineConfig, site: SiteDoc, from: string, to: string) {
  const docs = await collectRange<Counter>(mainDb(config), counterId(site, from), counterId(site, to));
  return docs.reduce((sum, doc) => sum + doc.pageviews, 0);
}
