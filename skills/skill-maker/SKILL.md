---
name: skill-maker
description: Makes a new skill (a SKILL.md file of instructions) for a task the user does again and again, tests it, then saves it in LMZH once the user says yes. Use when the user asks to make, create, write, build or design a skill, to turn a routine, checklist, prompt or way of working into a skill, or to improve or fix a skill they already have.
---

# Skill maker

A skill is a folder with a file named SKILL.md: a name, a description, then instructions that a
model follows. Until a skill is used, a model sees only its name and description, so the
description decides whether the skill is ever picked. The instructions decide how good the result is.

Do these seven steps in order. Do not skip a step. If you can, read `guide.md` of this skill first
for deeper advice (it helps most with skills that are long or creative).

## Step 1. Understand the task

**If the user said "just make it"** (or "use your judgement", "no questions"): ask nothing.
Choose sensible answers, say in one line which ones you chose, and go on to step 2.

**Otherwise, always ask first**, even when the task looks clear: a skill built on guesses fails
in real use. Your first reply is ONLY questions, no skill text yet, even if the user pasted a lot.
Ask, in ONE short message, only what the user has not told you yet (at most 4 questions):
1. What should the skill do? Who is it for?
2. Two or three requests the user would really type when they want it.
3. What goes in (the input) and what must come out? Ask for a sample of a good output.
4. Rules: what must it always do, and never do?

Then stop and wait for the answers.

If the user pasted material the skill must use (a policy, a price list, a style guide), keep it
word for word: it goes in its own file in step 4.

## Step 2. Choose how strict the skill is

- **Strict** for exact work: data, numbers, tables, formats, checklists, anything another program
  or person relies on. Write exact steps, an exact output format and firm rules.
- **Flexible** for creative or judgement work: writing, advice, tone. Write the goal, the qualities
  that make a good result, and limits, and let the model choose the words.

## Step 3. Name it and write the description

- Name: lowercase words joined by hyphens, 2 to 4 words, like `expense-summary`.
- Description (at most 400 characters): `<What it does, starting with a verb>. Use when <the
  requests, words and kinds of input that should trigger it>.` Use the words from step 1's requests.
- Name the exact subject in the description ("leave policy questions", not "questions"), so
  unrelated requests (trivia, other topics) never match it.
- Trigger check: write 3 realistic requests that SHOULD pick this skill and 1 close-but-different
  request that should NOT. Make sure the description clearly matches the 3 and not the 1. Fix it if not.

## Step 4. Write SKILL.md

Use this shape. Write to the model that will use the skill, in short commands. Keep it under 150 lines.

```
---
name: <name>
description: <description>
---

# <Title>

<One or two sentences: what it produces, for whom, and why it matters.>

## Steps
1. <One action, as a command.>
2. <...> (3 to 7 steps)

## Output format
<The exact shape of the answer: headings, table columns, order, length. Show it.>

## Rules
- <Always or never ...>, because <the reason>.
- If <a likely problem: missing input, unclear request, too much input>, then <what to do>.

## Example
Input:
<a realistic input>

Output:
<the complete, correct answer for that input>
```

- Copy every detail of the user's answers and sample into the skill: their exact names
  (categories, columns, headings), symbols, number format, length, and which item goes where.
  If the sample puts "groceries" under Food, write that as a rule. Never swap in your own.
- Give each rule its reason ("because ..."): models follow rules better when they know why.
- Use the same word for the same thing everywhere (do not switch between "entry" and "item").
- Nothing that goes out of date: no "this year", no prices or versions that change.
- Long material the skill must look up (a policy, a style guide, a list of terms) goes in its own
  file, such as `reference.md`, copied in full. Step 1 of the skill must be: "Read reference.md
  first and answer only from it." Without that file the skill knows nothing. Only text files: .md, .txt, .json, .csv, .yaml.
- The example must be complete and correct, never "...": models copy its shape.

## Step 5. Test it before showing it

1. Take one of the requests from step 3 (or the user's sample input).
2. Follow your draft skill exactly as written, as if you had never seen this conversation, and
   write the output it produces.
3. Compare it with the user's sample and rules, point by point: same names, same format, same
   length, every rule kept, no "[...]" or made-up facts. Also check the skill itself: every file
   it names exists in your draft, it has all four sections (Steps, Output format, Rules,
   Example), no item is sorted into two places, Rules has at least two "If <problem>, then <action>" lines, and
   the example output obeys every rule. Write down every problem.
4. Fix the skill and test again. Stop after 2 rounds, or when there are no problems.

## Step 6. Show it and ask (always, even after "just make it")

Show the user, in this order:
1. Every file of the skill, each in its own code block.
2. The trigger check: the 3 requests that pick it and the 1 that does not.
3. The test output from step 5, and what you changed after testing.

Then ask exactly: "Shall I save this skill in LMZH?" Wait for the answer. If the user wants
changes, make them, test again, and show the full files again.

## Step 7. Save it (only after the user said yes)

Never call `save_skill` in the same reply that first shows the skill: the user must see it first.

Call the `save_skill` tool with the name and every file (SKILL.md first, with its full text).
Include every file SKILL.md names, such as `policy.md` with the full pasted text: a skill that
points to a missing file is broken. Pass the whole text, down to the last line of the Example:
never cut a file short.
LMZH asks the user to allow it and checks it with the NVIDIA skill scanner. Then tell the user, in
one or two sentences, that it is saved and how to use it: ask for the task, or type /<name> first.

If there is no `save_skill` tool, tell the user to put the files in a folder named after the skill
and add that folder on LMZH's Skills page (Add a skill folder).

## Improving a skill the user already has

Read it first with `load_skill`. Ask what goes wrong with it. Keep what works, then do steps 3 to 7.
Save it as `<name>-v2` unless the user says otherwise.

For a finished example of a strict skill, read `example.md` of this skill.
