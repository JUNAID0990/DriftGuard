import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCategoricalDistribution,
  applyBenjaminiHochberg,
  calculatePSI,
  chiSquareSurvival,
  ksTestTwoSample,
  profileTable,
  runDriftAnalysis,
} from './driftEngine.ts';

test('ksTestTwoSample returns D=0 and p=1 for identical distributions', () => {
  const sample = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const res = ksTestTwoSample(sample, sample);
  assert.equal(res.statistic, 0);
  assert.equal(res.pValue, 1);
});

test('ksTestTwoSample detects strong mean shift with high D and low p-value', () => {
  const ref = Array.from({ length: 200 }, (_, i) => i * 0.5);
  const cur = Array.from({ length: 200 }, (_, i) => i * 0.5 + 80);
  const res = ksTestTwoSample(ref, cur);
  assert.ok(res.statistic > 0.7, `expected D > 0.7, got ${res.statistic}`);
  assert.ok(res.pValue < 0.001, `expected p < 0.001, got ${res.pValue}`);
});

test('calculatePSI yields near-zero for identical distributions and high value for shifted data', () => {
  const ref = Array.from({ length: 500 }, (_, i) => i);
  const identical = calculatePSI(ref, ref, 10);
  assert.ok(identical.psi < 0.001, `expected PSI ~0, got ${identical.psi}`);

  const shifted = ref.map((v) => v + 400);
  const drift = calculatePSI(ref, shifted, 10);
  assert.ok(drift.psi > 0.5, `expected PSI > 0.5, got ${drift.psi}`);
  assert.equal(drift.histogram.length, 10);
});

test('chiSquareSurvival matches known reference critical values', () => {
  // df=1, chi2=3.841459 -> p ~ 0.05
  const p1 = chiSquareSurvival(3.841459, 1);
  assert.ok(Math.abs(p1 - 0.05) < 0.002, `expected ~0.05, got ${p1}`);

  // df=3, chi2=7.814728 -> p ~ 0.05
  const p3 = chiSquareSurvival(7.814728, 3);
  assert.ok(Math.abs(p3 - 0.05) < 0.002, `expected ~0.05, got ${p3}`);
});

test('analyzeCategoricalDistribution detects unseen categories and JSD', () => {
  const ref = [...Array(60).fill('North'), ...Array(40).fill('South')];
  const cur = [...Array(20).fill('North'), ...Array(40).fill('South'), ...Array(40).fill('West')];
  const res = analyzeCategoricalDistribution(ref, cur);
  assert.deepEqual(res.newCategories, ['West']);
  assert.ok(res.jsDivergence > 0.15, `expected JSD > 0.15, got ${res.jsDivergence}`);
  assert.ok(res.pValue < 0.001, `expected p < 0.001, got ${res.pValue}`);
});

test('applyBenjaminiHochberg adjusts p-values monotonically', () => {
  const adjusted = applyBenjaminiHochberg([0.001, 0.02, 0.04, 0.5, null]);
  assert.equal(adjusted[4], null);
  assert.ok((adjusted[0] ?? 0) <= (adjusted[1] ?? 0));
  assert.ok((adjusted[1] ?? 0) <= (adjusted[2] ?? 0));
  assert.ok((adjusted[2] ?? 0) <= (adjusted[3] ?? 0));
  assert.ok((adjusted[0] ?? 0) >= 0.001);
});

test('runDriftAnalysis handles schema changes, empty columns, and constant columns', () => {
  const headersRef = ['age', 'empty_col', 'const_col', 'plan', 'dropped_col'];
  const headersCur = ['age', 'empty_col', 'const_col', 'plan', 'added_col'];

  const refRows = Array.from({ length: 60 }, (_, i) => ({
    age: String(25 + (i % 15)),
    empty_col: '',
    const_col: '10',
    plan: i % 2 === 0 ? 'basic' : 'pro',
    dropped_col: 'x',
  }));
  const curRows = Array.from({ length: 60 }, (_, i) => ({
    age: String(55 + (i % 15)),
    empty_col: '',
    const_col: '10',
    plan: i % 2 === 0 ? 'basic' : 'pro',
    added_col: 'y',
  }));

  const refTable = profileTable(headersRef, refRows);
  const curTable = profileTable(headersCur, curRows);
  const output = runDriftAnalysis('test_run', refTable, curTable);

  assert.equal(output.overallStatus, 'critical');
  assert.deepEqual(output.schemaChanges.addedColumns, ['added_col']);
  assert.deepEqual(output.schemaChanges.removedColumns, ['dropped_col']);

  const age = output.features.find((f) => f.featureName === 'age');
  const empty = output.features.find((f) => f.featureName === 'empty_col');
  const constant = output.features.find((f) => f.featureName === 'const_col');
  assert.equal(age?.driftStatus, 'significant');
  assert.equal(empty?.driftStatus, 'error');
  assert.equal(constant?.driftStatus, 'normal');
});

test('ksTestTwoSample returns exact p=1 when n1=1 and n2=1', () => {
  const res = ksTestTwoSample([1], [100]);
  assert.equal(res.statistic, 1);
  assert.equal(res.pValue, 1);
});

test('calculatePSI matches sum of bin psiContributions for constant shifted column', () => {
  const same = calculatePSI([5, 5, 5, 5], [5, 5, 5, 5]);
  assert.equal(same.psi, 0);
  assert.equal(same.histogram[0].psiContribution, 0);

  const shifted = calculatePSI([5, 5, 5, 5], [9, 9, 9, 9]);
  const binSum = shifted.histogram.reduce((acc, b) => acc + b.psiContribution, 0);
  assert.ok(
    Math.abs(shifted.psi - binSum) < 0.001,
    `expected PSI (${shifted.psi}) to match bin sum (${binSum})`
  );
});

test('runDriftAnalysis flags incompatible type mismatches as error', () => {
  const ref = profileTable(
    ['id'],
    Array.from({ length: 40 }, (_, i) => ({ id: String(i + 1) }))
  );
  const cur = profileTable(
    ['id'],
    Array.from({ length: 40 }, (_, i) => ({ id: `user_${i}` }))
  );
  const out = runDriftAnalysis('mismatch_run', ref, cur);
  assert.equal(out.overallStatus, 'critical');
  assert.equal(out.schemaChanges.typeMismatches.length, 1);
  assert.equal(out.features[0].driftStatus, 'error');
});

test('calculatePSI bin contributions sum cleanly to reported PSI on continuous data', () => {
  const ref = Array.from({ length: 300 }, (_, i) => i * 0.5);
  const cur = Array.from({ length: 300 }, (_, i) => i * 0.5 + 25);
  const res = calculatePSI(ref, cur, 10);
  const binSum = res.histogram.reduce((acc, b) => acc + b.psiContribution, 0);
  assert.ok(Math.abs(res.psi - binSum) < 0.0001);
});
