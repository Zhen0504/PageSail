import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  buildBlindSetDraftFromEvents,
  parseRagUserEventsExport,
  renderBlindSetDraftMarkdown,
} from './ragUserEventsBlindSet';

type Args = Map<string, string[]>;

const parseArgs = (argv: string[]): Args => {
  const args: Args = new Map();
  for (let index = 2; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) {
      continue;
    }
    const key = item.slice(2);
    const next = argv[index + 1];
    const values = args.get(key) || [];
    if (!next || next.startsWith('--')) {
      args.set(key, [...values, 'true']);
    } else {
      args.set(key, [...values, next]);
      index += 1;
    }
  }
  return args;
};

const getArg = (args: Args, key: string): string | undefined => args.get(key)?.at(-1);

const printHelp = (): void => {
  console.log(`Usage: node --import tsx scripts/build_rag_blind_set_from_events.ts --input <events.json> [options]

Options:
  --input <path>             Exported JSON from window.__readverseRagUserEvents.exportJson(); repeat for multiple files
  --output <path>            Draft JSON path (default: ../backend/reports/rag_user_blind_set_draft.json)
  --markdown-output <path>   Draft Markdown path (default: ../docs/qa/rag-user-blind-set-draft.md)
  --no-markdown              Only write JSON
  --help, -h                 Print this help and exit
`);
};

const args = parseArgs(process.argv);

if (args.has('help') || args.has('h')) {
  printHelp();
  process.exit(0);
}

const inputPaths = args.get('input') || [];
if (inputPaths.length === 0) {
  printHelp();
  throw new Error('--input is required.');
}

const outputPath = path.resolve(
  process.cwd(),
  getArg(args, 'output') || '../backend/reports/rag_user_blind_set_draft.json',
);
const markdownOutputPath = args.has('no-markdown')
  ? null
  : path.resolve(process.cwd(), getArg(args, 'markdown-output') || '../docs/qa/rag-user-blind-set-draft.md');

const payloads = await Promise.all(
  inputPaths.map(async (inputPath) => parseRagUserEventsExport(await readFile(path.resolve(process.cwd(), inputPath), 'utf8'))),
);
const eventsById = new Map(payloads.flatMap((payload) => payload.events).map((event) => [event.id, event]));
const payload = {
  exportedAt: payloads.at(-1)?.exportedAt || null,
  events: Array.from(eventsById.values()).sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
};
const draft = buildBlindSetDraftFromEvents(payload);

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(draft, null, 2)}\n`, 'utf8');

if (markdownOutputPath) {
  await mkdir(path.dirname(markdownOutputPath), { recursive: true });
  await writeFile(markdownOutputPath, renderBlindSetDraftMarkdown(draft), 'utf8');
}

console.log(
  `Wrote ${draft.summary.caseCount} blind-set draft cases from ${draft.summary.sourceEventCount} unique events across ${inputPaths.length} input file(s).`,
);
console.log(`JSON: ${outputPath}`);
if (markdownOutputPath) {
  console.log(`Markdown: ${markdownOutputPath}`);
}
