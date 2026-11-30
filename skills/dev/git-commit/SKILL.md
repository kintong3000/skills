---
allowed-tools: Bash(git add:*), Bash(git status:*), Bash(git commit:*)
name: git-commit
description: Create a git commit
---



## Context

- Current git status: !`git status`
- Current git diff (staged and unstaged changes): !`git diff HEAD`
- Current branch: !`git branch --show-current`
- Recent commits: !`git log --oneline -10`

## Your task

Based on the above changes, create a single git commit.

You have the capability to call multiple tools in a single response. Stage and create the commit using a single message. Do not use any other tools or do anything else. Do not send any other text or messages besides these tool calls.



## Commit specification

The commit message should be structured as follows:

------

```
<type>[optional scope]: <description>

[optional body]

```

type is used to indicate the category of the commit, and only the following 7 identifiers are allowed.

```
feat: new feature (feature)

fix: bug fix

docs: documentation

style: formatting (changes that do not affect code execution)

refactor: refactoring (code changes that are not new features and not bug fixes)

test: adding tests

chore: changes to the build process or auxiliary tools
```



## Rules

Do not add descriptions about model generation.

