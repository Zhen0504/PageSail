import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { evaluateBlindSetV1, renderBlindSetEvalMarkdown } from './ragUserBlindSetEval';
import type { FinalBlindSet } from './ragUserBlindSetV1';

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
  console.log(`Usage: node --import tsx scripts/eval_rag_blind_set_v1.ts [options]

Options:
  --input <path>             Final v1 blind-set JSON (default: ../backend/reports/rag_user_blind_set.v1.json)
  --output <path>            Eval JSON path (default: ../backend/reports/rag_user_blind_set_v1_eval.json)
  --markdown-output <path>   Eval Markdown path (default: ../docs/qa/rag-user-blind-set-v1-eval.md)
  --no-markdown              Only write JSON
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

const inputPath = args.get('input') || '../backend/reports/rag_user_blind_set.v1.json';
const outputPath = path.resolve(
  process.cwd(),
  args.get('output') || '../backend/reports/rag_user_blind_set_v1_eval.json',
);
const markdownOutputPath = args.has('no-markdown')
  ? null
  : path.resolve(process.cwd(), args.get('markdown-output') || '../docs/qa/rag-user-blind-set-v1-eval.md');

const finalSet = await readJson<FinalBlindSet>(inputPath);
const report = evaluateBlindSetV1(finalSet);

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

if (markdownOutputPath) {
  await mkdir(path.dirname(markdownOutputPath), { recursive: true });
  await writeFile(markdownOutputPath, renderBlindSetEvalMarkdown(report), 'utf8');
}

console.log(
  `Evaluated blind set ${report.sourceBlindSetVersion}: ${report.summary.strictPassCount}/${report.summary.totalCases} strict pass.`,
);
console.log(
  `Retrieval: ${report.summary.retrieval.strictPassCount}/${report.summary.retrieval.total}; ` +
    `QA: ${report.summary.readerQa.strictPassCount}/${report.summary.readerQa.total}.`,
);
console.log(`JSON: ${outputPath}`);
if (markdownOutputPath) {
  console.log(`Markdown: ${markdownOutputPath}`);
}
