import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildPersonaSimulationArtifacts,
  PERSONA_SCENARIOS,
  renderPersonaSimulationMarkdown,
  SIMULATION_BOUNDARY,
} from './ragPersonaSimulatedSet';

test('buildPersonaSimulationArtifacts creates isolated persona-simulated expansion data', () => {
  const artifacts = buildPersonaSimulationArtifacts('2026-06-07T15:00:00.000Z');

  assert.equal(PERSONA_SCENARIOS.length, 12);
  assert.equal(artifacts.events.summary?.source, 'persona_simulated');
  assert.equal(artifacts.events.events.length, 84);
  assert.equal(artifacts.draft.summary.caseCount, 36);
  assert.equal(artifacts.draft.summary.retrievalCaseCount, 24);
  assert.equal(artifacts.draft.summary.readerQaCaseCount, 12);
  assert.equal(artifacts.labels.labelSource, 'persona_simulated_codex_generated');
  assert.equal(artifacts.labels.finalLabelStatus, 'persona_simulated_generated_label');
  assert.equal(artifacts.finalSet.summary.finalCaseCount, 36);
  assert.equal(artifacts.finalSet.summary.excludedCaseCount, 0);
  assert.ok(artifacts.finalSet.cases.every((item) => item.labelStatus === 'persona_simulated_generated_label'));
  assert.equal(artifacts.finalSet.labelingBoundary, SIMULATION_BOUNDARY);
});

test('persona simulated eval keeps negative and weak QA cases as regression targets', () => {
  const artifacts = buildPersonaSimulationArtifacts('2026-06-07T15:00:00.000Z');

  assert.equal(artifacts.evalReport.summary.totalCases, 36);
  assert.equal(artifacts.evalReport.summary.strictPassCount, 26);
  assert.equal(artifacts.evalReport.summary.retrieval.total, 24);
  assert.equal(artifacts.evalReport.summary.retrieval.strictPassCount, 18);
  assert.equal(artifacts.evalReport.summary.retrieval.negativeFalsePositiveCount, 6);
  assert.equal(artifacts.evalReport.summary.readerQa.total, 12);
  assert.equal(artifacts.evalReport.summary.readerQa.strictPassCount, 8);
  assert.equal(artifacts.evalReport.failures.length, 10);
});

test('renderPersonaSimulationMarkdown states the simulation boundary and persona coverage', () => {
  const artifacts = buildPersonaSimulationArtifacts('2026-06-07T15:00:00.000Z');
  const markdown = renderPersonaSimulationMarkdown(artifacts);

  assert.match(markdown, /Persona-simulated expansion/);
  assert.match(markdown, /not real user behavior/);
  assert.match(markdown, /增长产品经理/);
  assert.match(markdown, /初学者/);
  assert.match(markdown, /Strict pass: 26\/36/);
});
