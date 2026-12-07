import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  buildFinalBlindSetV1,
  renderFinalBlindSetMarkdown,
  validateFinalBlindSet,
  type BlindSetLabelSuggestions,
} from './ragUserBlindSetV1';
import type { BlindSetDraft } from './ragUserEventsBlindSet';

type Args = Map<string, string>;

const parseArgs = (argv: string[]): Args => {
  const args: Args = new Map();
  for (let index = 2; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) {
      continue;
    }
    const key = item.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) {
      args.set(key, 'true');
    } else {
      args.set(key, next);
      index += 1;
    }
  }
  return args;
};

const printHelp = (): void => {
  console.log(`Usage: node --import tsx scripts/build_rag_blind_set_v1.ts [options]

Options:
  --draft <path>             Blind-set draft JSON (default: ../backend/reports/rag_user_blind_set_draft.json)
  --labels <path>            Label suggestions JSON (default: ../backend/reports/rag_user_blind_set_label_suggestions.json)
  --output <path>            Final v1 JSON path (default: ../backend/reports/rag_user_blind_set.v1.json)
  --markdown-output <path>   Final v1 Markdown path (default: ../docs/qa/rag-user-blind-set-v1.md)
  --validate-only            Validate existing --output instead of rebuilding it
  --help, -h                 Print this help and exit
`);
};

const readJson = async <T>(filePath: string): Promise<T> =>
  JSON.parse(await readFile(path.resolve(process.cwd(), filePath), 'utf8')) as T;

const args = parseArgs(process.argv);

if (args.has('help') || args.has('h')) {
  printHelp();
  process.exit(0);
}

const draftPath = args.get('draft') || '../backend/reports/rag_user_blind_set_draft.json';
const labelsPath = args.get('labels') || '../backend/reports/rag_user_blind_set_label_suggestions.json';
const outputPath = path.resolve(process.cwd(), args.get('output') || '../backend/reports/rag_user_blind_set.v1.json');
const markdownOutputPath = path.resolve(
  process.cwd(),
  args.get('markdown-output') || '../docs/qa/rag-user-blind-set-v1.md',
);

if (args.has('validate-only')) {
  const finalSet = await readJson<ReturnType<typeof buildFinalBlindSetV1>>(outputPath);
  const validation = validateFinalBlindSet(finalSet);
  if (!validation.ok) {
    throw new Error(validation.errors.join('\n'));
  }
  console.log(`Validated final blind set: ${validation.summary.finalCaseCount} cases.`);
  process.exit(0);
}

const draft = await readJson<BlindSetDraft>(draftPath);
const suggestions = await readJson<BlindSetLabelSuggestions>(labelsPath);
const finalSet = buildFinalBlindSetV1(draft, suggestions);

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(finalSet, null, 2)}\n`, 'utf8');

await mkdir(path.dirname(markdownOutputPath), { recursive: true });
await writeFile(markdownOutputPath, renderFinalBlindSetMarkdown(finalSet), 'utf8');

console.log(`Wrote final blind set ${finalSet.version} with ${finalSet.summary.finalCaseCount} cases.`);
console.log(`JSON: ${outputPath}`);
console.log(`Markdown: ${markdownOutputPath}`);
