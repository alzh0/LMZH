# Guide: what makes a skill excellent

Read this for skills that are long, creative, or built on reference material. Each section says
what to do and why.

## 1. The description is the trigger

A model picks a skill only from its name and description, among many others. So:
- Start with what the skill produces, as a verb: "Turns...", "Writes...", "Answers...".
- Then "Use when ..." with the words people really type ("standup", "daily update", "status"),
  the kinds of input ("pasted notes", "a CSV", "a transcript") and the situations.
- Name the input and output concretely. "Helps with documents" never triggers; "Turns a pasted
  meeting transcript into minutes with decisions and action items" does.
- Stay narrow enough that unrelated requests do not pick it. A skill that fires on everything gets
  in the way of the user's other work.
- Write in the third person ("Turns ...", not "I turn ..." or "You can ...").

## 2. Freedom: strict steps or guidance

Match the instructions to how fragile the task is.
- Fragile (numbers, tables, a fixed format, legal or medical wording, anything parsed by a program):
  exact numbered steps, the exact output template, firm rules, and what to do on every odd input.
  Small changes break these tasks, so leave no room.
- Creative (toasts, stories, emails, advice): describe the goal, the audience, the tone, what a
  great result has, and hard limits (length, never mean, no made-up facts). Give one or two
  examples of the tone, and tell the model to write its own words rather than copy the example.
- Mixed tasks: strict where it matters (the format), free where it helps (the wording).

## 3. Rules with reasons

A rule without a reason is followed too literally or ignored. "Never invent amounts, because the
user pays these bills" is followed better than "Never invent amounts". Keep each rule to one line.

## 4. Examples are the strongest instruction

- Give at least one complete input and its complete output. Smaller models copy its shape exactly,
  so it must be correct in every detail (sums add up, names match, the format is the real one).
- For creative skills, give two short examples that differ, so the model learns the quality and
  not the words.
- Never put placeholders like "..." or "<text>" inside the example.

## 5. Edge cases

Think of the three most likely problems and say what to do for each, for example:
- the input is missing or empty: ask one short question;
- part of the input is unclear (an item with no amount): keep it visible, do not guess;
- the request is outside the skill (a different task): answer normally, without the skill's format.

## 6. Reference material (progressive disclosure)

Keep SKILL.md short: the steps, the format, the rules, an example. Put long material in its own file:
- `reference.md` for a policy, a style guide, a glossary or facts the skill must use;
- name files by what they hold (`policy.md`, `terms.csv`), one topic per file.
In Steps, say exactly when to read each file ("Read policy.md before answering, and answer only
from it"). The model reads them only when needed, which keeps every chat lighter. When answers
must come only from the reference, say what to reply when it does not cover the question
("The policy does not say.").

## 7. Words and length

- One word for one thing, everywhere.
- Short sentences in the active voice, written as commands to the model.
- No information that goes out of date (years, prices, versions, "latest").
- Under 150 lines for SKILL.md. Cut anything a capable model already knows.

## 8. Test, critique, revise

The draft is never the final skill. Run it on a realistic request exactly as written, then ask:
- Does the output match the user's sample in format and quality?
- Would the description pick this skill for each of the 3 trigger requests, and skip the 1 that
  should not trigger?
- Which rule was ignored, and is its reason clear? Which step was confusing?
Fix the skill, not the output, and test again.

## 9. Common mistakes

- A vague description, so the skill is never picked.
- Steps that describe instead of instruct ("The skill looks at...") instead of "Look at...".
- An example that is wrong or incomplete, which teaches the wrong thing.
- Reference text pasted into SKILL.md, which makes it long and hard to update.
- Rules that contradict the example.
