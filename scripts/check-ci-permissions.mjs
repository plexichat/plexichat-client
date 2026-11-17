#!/usr/bin/env node
/**
 * Enforce least-privilege job permissions and bounded token scopes.
 *
 * The client pipeline reads group/project variables and gets a CI_JOB_TOKEN
 * in every job. This gate parses .gitlab-ci.yml as text (no YAML dependency,
 * so it runs before npm ci) and fails when:
 *
 *   * a privileged variable is used by a job that is not allowlisted for it;
 *   * a write job does not mint an OIDC token with the policy's bounded aud;
 *   * an id_tokens entry has no aud, or an audience outside the policy; or
 *   * a job outside the declared write jobs runs `git push`.
 *
 * Changing the budget means changing scripts/ci-permissions-policy.json in a
 * reviewed commit, not slipping a variable into an unrelated job.
 *
 * Run with: node scripts/check-ci-permissions.mjs [--root /path/to/repo]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');
const POLICY = path.join(HERE, 'ci-permissions-policy.json');
const PUSH = /\bgit\s+push\b/;

/** @param {string[]} argv */
function rootFrom(argv) {
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--root' && argv[i + 1]) return path.resolve(argv[i + 1]);
    }
    return DEFAULT_ROOT;
}

/** @param {string} text */
function parseJobs(text) {
    const jobs = new Map();
    let current = null;
    for (const line of text.split('\n')) {
        if (!line.trim() || line.trimStart().startsWith('#')) continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0 && line.trimEnd().endsWith(':')) {
            current = { name: line.trimEnd().slice(0, -1), body: [] };
            jobs.set(current.name, current);
        } else if (current) {
            current.body.push(line);
        }
    }
    return [...jobs.values()].filter((job) => /stage:|script:|extends:|trigger:/.test(job.body.join('\n')));
}

/** @param {{name: string, body: string[]}} job @param {string[]} errors */
function checkOidc(job, policy, errors) {
    const body = job.body.join('\n');
    const tokens = [];
    for (let i = 0; i < job.body.length; i += 1) {
        if (!/^\s{2}id_tokens:\s*(?:#.*)?$/.test(job.body[i])) continue;
        for (let j = i + 1; j < job.body.length; j += 1) {
            const line = job.body[j];
            if (line.trim() && !line.trimStart().startsWith('#') && line.length - line.trimStart().length <= 2) break;
            const match = /^\s{4}([A-Za-z_][A-Za-z0-9_]*):\s*(?:#.*)?$/.exec(line);
            if (match) tokens.push({ name: match[1], index: j });
        }
    }
    if (tokens.length === 0) {
        if (policy.required_oidc_jobs.includes(job.name)) {
            errors.push(`${job.name}: write job must mint an OIDC token with aud '${policy.required_aud}'`);
        }
        return;
    }
    for (const token of tokens) {
        const aud = job.body
            .slice(token.index + 1)
            .find((line) => /^\s+aud:/.test(line))
            ?.match(/aud:\s*(?:\"|')?(\S+?)(?:\"|')?\s*(?:#.*)?$/)?.[1];
        if (!aud) {
            errors.push(`${job.name}: id token ${token.name} has no aud; token scope is unbounded`);
        } else if (aud !== policy.required_aud) {
            errors.push(`${job.name}: id token ${token.name} audience '${aud}' is outside the policy audience`);
        }
    }
    if (/\bid_tokens:/.test(body) && tokens.length === 0) {
        errors.push(`${job.name}: id_tokens declares no token`);
    }
}

function main() {
    const root = rootFrom(process.argv.slice(2));
    const policy = JSON.parse(fs.readFileSync(POLICY, 'utf8'));
    const errors = [];
    const ciPath = path.join(root, '.gitlab-ci.yml');
    for (const job of parseJobs(fs.readFileSync(ciPath, 'utf8'))) {
        const body = job.body.join('\n');
        const allowed = new Set(policy.var_allowlist[job.name] ?? []);
        for (const variable of policy.privileged_vars) {
            const used = new RegExp(`\\b${variable}\\b`).test(body);
            if (used && !allowed.has(variable)) {
                errors.push(`${job.name}: privileged variable ${variable} is not allowed for this job`);
            }
            if (!used && allowed.has(variable)) {
                errors.push(`${job.name}: declared privileged variable ${variable} is no longer used; narrow the policy`);
            }
        }
        if (PUSH.test(body) && !policy.write_jobs.includes(job.name)) {
            errors.push(`${job.name}: runs 'git push' but is not a declared write job`);
        }
        checkOidc(job, policy, errors);
    }
    if (errors.length > 0) {
        console.error('FAIL: CI permissions policy violated');
        for (const error of errors) console.error(`  - ${error}`);
        process.exitCode = 1;
        return;
    }
    console.log('CI permissions OK: privileged variables, writes and OIDC audiences are scoped');
}

main();
