# A finished skill, start to end

The user asked: "Make me a skill that turns my messy bug notes into a proper bug report for my team."
They answered the questions: the input is pasted notes or a chat log; the output is a report the team
can act on; it must never guess steps that are not in the notes.

This is the SKILL.md that came out of it:

```
---
name: bug-report-writer
description: Turns rough notes about a software problem into a clear bug report with steps to reproduce, expected and actual behaviour, and open questions. Use when the user pastes bug notes, an error message, a chat log about a problem, or asks to write, clean up or file a bug report or issue.
---

# Bug report writer

Turns rough notes about a problem into a bug report a developer can act on without asking questions.

## Steps
1. Read the notes and find: what the user did, what they expected, what happened instead, and where (app, version, device).
2. Write the title: the problem in under 12 words, naming the feature, not the user.
3. Write the steps to reproduce as a numbered list, one action per line, only from the notes.
4. Copy error messages exactly, in a code block.
5. List anything important that is missing under "Open questions".

## Output format
**Title:** <one line>

**Where:** <app, version, device; "not stated" if missing>

**Steps to reproduce**
1. <step>

**Expected:** <one sentence>

**Actual:** <one sentence>

**Error message**
<code block, or "none given">

**Open questions**
- <question>

## Rules
- Never invent steps, versions or messages that are not in the notes: put them under Open questions instead.
- Keep the user's wording for error messages, exactly.
- If the notes describe two different problems, write two reports, one after the other.
- If the notes are too short to say what went wrong, ask one question instead of writing a report.

## Example
Input:
app crashed again when i exported the chat to pdf, it says "TypeError: cannot read 'pages'" happens every time on the big chat, small ones fine. windows 11, lmzh 0.1

Output:
**Title:** Exporting a long chat to PDF crashes the app

**Where:** LMZH 0.1, Windows 11

**Steps to reproduce**
1. Open a long chat.
2. Export it to PDF.

**Expected:** The chat is saved as a PDF.

**Actual:** The app crashes, every time, for long chats only (short chats export fine).

**Error message**
    TypeError: cannot read 'pages'

**Open questions**
- How many messages make a chat "big" here?
- Does it happen with other export formats?
```

Trigger check (step 3):
- Should pick it: "can you turn these notes into a bug report", "write up this crash for the dev team: ...",
  "file an issue for this error: TypeError ...".
- Should not pick it: "explain what a TypeError is" (a question about errors, not a report to write).

Test (step 5): the draft was run on the example input. The first output guessed "Windows 11, latest
version", so a rule was added: never invent versions, put them under Open questions. The second
test followed every rule, so the skill was shown to the user.

Why it works: the description holds the words people type ("bug report", "issue", "error message",
"chat log"); each step is one action; the output format is exact; the rules cover the two common
problems (missing details, two bugs in one note); and the example shows the full answer.
