import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { renderBlindSetDraftMarkdown } from './ragUserEventsBlindSet';
import { renderFinalBlindSetMarkdown } from './ragUserBlindSetV1';
import { renderBlindSetEvalMarkdown } from './ragUserBlindSetEval';
import { buildPersonaSimulationArtifacts, renderPersonaSimulationMarkdown } from './ragPersonaSimulatedSet';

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
  console.log(`Usage: node --import tsx scripts/build_rag_persona_simulated_set.ts [options]

Options:
  --events-output <path>     Simulated event export JSON (default: ../backend/reports/rag_persona_simulated_user_events.json)
  --draft-output <path>      Simulated draft JSON (default: ../backend/reports/rag_persona_simulated_blind_set_draft.json)
  --labels-output <path>     Simulated labels JSON (default: ../backend/reports/rag_persona_simulated_label_suggestions.json)
  --final-output <path>      Simulated final set JSON (default: ../backend/reports/rag_persona_simulated_blind_set.v1.json)
  --eval-output <path>       Simulated eval JSON (default: ../backend/reports/rag_persona_simulated_blind_set_eval.json)
  --report-output <path>     Simulated report Markdown (default: ../docs/qa/rag-persona-simulated-expansion.md)
  --help, -h                 Print this help and exit
`);
};

const writeJson = async (filePath: string, value: unknown): Promise<void> => {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

const writeText = async (filePath: string, value: string): Promise<void> => {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, value, 'utf8');
};

const args = parseArgs(process.argv);

if (args.has('help') || args.has('h')) {
  printHelp();
  process.exit(0);
}

const resolveOutput = (key: string, fallback: string): string => path.resolve(process.cwd(), args.get(key) || fallback);

const eventsOutput = resolveOutput('events-output', '../backend/reports/rag_persona_simulated_user_events.json');
const draftOutput = resolveOutput('draft-output', '../backend/reports/rag_persona_simulated_blind_set_draft.json');
const labelsOutput = resolveOutput('labels-output', '../backend/reports/rag_persona_simulated_label_suggestions.json');
const finalOutput = resolveOutput('final-output', '../backend/reports/rag_persona_simulated_blind_set.v1.json');
const evalOutput = resolveOutput('eval-output', '../backend/reports/rag_persona_simulated_blind_set_eval.json');
const reportOutput = resolveOutput('report-output', '../docs/qa/rag-persona-simulated-expansion.md');
const draftMarkdownOutput = reportOutput.replace(/\.md$/, '-draft.md');
const finalMarkdownOutput = reportOutput.replace(/\.md$/, '-final.md');
const evalMarkdownOutput = reportOutput.replace(/\.md$/, '-eval.md');

const artifacts = buildPersonaSimulationArtifacts();

await writeJson(eventsOutput, artifacts.events);
await writeJson(draftOutput, artifacts.draft);
await writeJson(labelsOutput, artifacts.labels);
await writeJson(finalOutput, artifacts.finalSet);
await writeJson(evalOutput, artifacts.evalReport);

await writeText(reportOutput, renderPersonaSimulationMarkdown(artifacts));
await writeText(draftMarkdownOutput, renderBlindSetDraftMarkdown(artifacts.draft));
await writeText(finalMarkdownOutput, renderFinalBlindSetMarkdown(artifacts.finalSet));
await writeText(evalMarkdownOutput, renderBlindSetEvalMarkdown(artifacts.evalReport));

console.log(
  `Wrote persona simulated expansion: ${artifacts.finalSet.summary.finalCaseCount} cases from ${artifacts.events.events.length} events.`,
);
console.log(
  `Strict pass: ${artifacts.evalReport.summary.strictPassCount}/${artifacts.evalReport.summary.totalCases}; ` +
    `retrieval ${artifacts.evalReport.summary.retrieval.strictPassCount}/${artifacts.evalReport.summary.retrieval.total}; ` +
    `QA ${artifacts.evalReport.summary.readerQa.strictPassCount}/${artifacts.evalReport.summary.readerQa.total}.`,
);
console.log(`Events: ${eventsOutput}`);
console.log(`Final: ${finalOutput}`);
console.log(`Eval: ${evalOutput}`);
console.log(`Report: ${reportOutput}`);
