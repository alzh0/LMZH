---
name: skill-maker
description: Makes a new skill (a SKILL.md file of instructions) for a task the user does again and again, then saves it in LMZH once the user says yes. Use when the user asks to make, create, write, build or design a skill, to turn a routine, checklist, prompt or way of working into a skill, or to improve a skill they already have.
---

# Skill maker

A skill is a folder with a file named SKILL.md. Its first lines (the "front matter") give the skill a
name and a description. The rest is instructions a model follows when the skill is used. A model
only sees the name and the description until it decides to use the skill, so the description
decides whether the skill is ever used.

Follow these six steps in order. Do not skip a step.

## Step 1. Ask what the skill is for

If the user has not told you all of this yet, ask in ONE short message, at most 4 questions:
1. What task should the skill do? (one sentence)
2. When should it be used? Ask for 2 or 3 example requests the user would type.
3. What does the user give (the input), and what should come back (the output, its format and length)?
4. Any rules: things it must always do, or never do?

If the user already answered some of these, ask only for what is missing. If the user says "just
make it", choose sensible answers yourself and say which ones you chose.

## Step 2. Choose the name and write the description

- Name: lowercase words joined by hyphens, 2 to 4 words, at most 40 characters. Examples:
  `meeting-minutes`, `bug-report-writer`, `recipe-scaler`. No spaces, no capitals.
- Description: one or two sentences, at most 400 characters, in this pattern:
  `<What it does, starting with a verb>. Use when <the situations and request words that should
  trigger it>.`
  Put real trigger words in it: the words a user types ("summarize", "minutes", "recap"), the kind of
  input ("pasted notes", "a transcript"), and the goal. A vague description ("Helps with documents")
  means the skill is never used.

## Step 3. Write SKILL.md from this template

Write the instructions TO the model that will use the skill: short commands, like "List the
decisions first." Use the user's words for the task. Keep the whole file under 120 lines.

```
---
name: <name>
description: <description from step 2>
---

# <Title in plain words>

<One or two sentences: what this skill produces and for whom.>

## Steps
1. <First thing to do, as a command.>
2. <Next thing.>
3. <...> (3 to 7 steps; one action each)

## Output format
<Exactly what the answer looks like: headings, a table, a list, a length limit. Show the shape.>

## Rules
- <Always ...>
- <Never ...>
- If <a common problem>, then <what to do>.

## Example
Input:
<a short, realistic input>

Output:
<the complete answer for that input, in the exact output format>
```

The example matters most: smaller models copy its shape. Make it realistic and complete, not "...".

If the skill needs long reference material (a style guide, a list of terms, a big table), put it in
a second file such as `reference.md`, and add a line to the steps: "Read reference.md before step 2."
Only text files: .md, .txt, .json, .csv or .yaml. Skills in LMZH never run programs.

## Step 4. Check your draft

Go through every line of this list. Fix anything that fails, then check again.
- [ ] The front matter starts and ends with a line of three dashes (---).
- [ ] The name is lowercase with hyphens, and is the same everywhere.
- [ ] The description says what it does AND when to use it, with real trigger words.
- [ ] Every step is one clear action, written as a command.
- [ ] The output format is exact (headings, order, length).
- [ ] There is at least one complete example with input and output.
- [ ] It handles the obvious problem cases (missing input, too long, unclear request).
- [ ] Nothing in it asks for passwords, keys or personal data, opens web pages, or deletes anything.
- [ ] It is under 120 lines, with no filler.

## Step 5. Show it and ask

Show the user the complete SKILL.md (and any other file) in a code block. Then ask exactly:
"Shall I save this skill in LMZH?" Wait for the answer. If the user wants changes, make them and
show the full file again.

## Step 6. Save it (only after the user said yes)

Call the `save_skill` tool with the name and the files (at least SKILL.md, with its full text).
LMZH asks the user to allow it, checks the skill with the NVIDIA skill scanner, and adds it. Then
tell the user the result in one or two sentences, including how to use it: by just asking for the
task, or by typing /<name> before a message.

If there is no `save_skill` tool, tell the user: copy the text into a file named SKILL.md inside a
folder named after the skill, then add that folder in LMZH on the Skills page (Add skill).

## Improving an existing skill

If the user wants to improve a skill they have, read it first with `load_skill`, then do steps 2
to 6 with the changes. Keep what already works. Save it under a new name (for example
`<name>-v2`) unless the user says otherwise.

For a complete worked example of a finished skill, read the file `example.md` of this skill.
