---
type: audit
title: {{TITLE}}
status: open
created: {{YYYY-MM-DD}}
updated: {{YYYY-MM-DD}}
scope: [{{topic}}]
related: []
---

# Audit: {{TITLE}}

**Code:** `{{branch}}` at `{{commit}}` · **Scope:** {{area}} · **Checklist:** {{sections}}
**Method:** {{read, reproduced with tests, tried against the running program}}

## Summary

<!-- The state in a few sentences, then what to fix first. -->

## Findings

<!-- Critical: authority or a secret escapes. High: a protection can be bypassed under realistic conditions.
     Medium: needs unusual conditions. Low: weakens defence in depth or misleads. -->

### 1. {{one-line defect}} ({{severity}}, {{verified or reported}})

- **Where:** `{{file:line}}`
- **What is wrong:** {{what it does, and what it should do}}
- **How it goes wrong:** {{trigger, steps, result}}
- **Fix:** {{specific change}}
- **Proof:** {{the test that closes it}}

## Checked and sound

- {{what was traced and holds}}

## Not checked

- {{what, and why}}
