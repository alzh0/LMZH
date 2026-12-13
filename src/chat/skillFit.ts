// Skills are offered to the model only when the message fits one: its name, or real words of its
// description, appear in what the user wrote. A message of random letters (or one about something else)
// gets no skills at all, so a model cannot guess a skill name from an unknown word.

// Words too common to show that a message is about a skill.
const COMMON = new Set(('about above after again also always another answer anything asked asks because before being better '
  + 'could does doing done each either email even every everything example first from give given good have help here into just '
  + 'know like make makes many message more most much must need never often only other over please really same should show some '
  + 'something such sure take than that their them then there these they thing things this those through turn under until used '
  + 'user uses using very want wants well were what when where which while will with without word words work would write your').split(' '));

/** The words of a text worth matching on: four letters or more, not common ones, lower case, a plural s dropped. */
export function keyWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? []) {
    const word = w.replace(/'s$/, '').replace(/-+$/, '');
    if (COMMON.has(word)) continue;
    out.add(word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);
  }
  return out;
}

/**
 * The skills text (as `skills.system()` gives it: a header, then "- name: description" lines) cut down to the
 * skills that fit `message`; '' when none fits. A skill fits when the message names it (its name, or /name),
 * or shares at least one real word with its name or description.
 */
export function skillsThatFit(system: string, message: string): string {
  if (!system.trim()) return '';
  const lines = system.split('\n');
  const head = lines.filter((l) => !l.startsWith('- '));
  const skills = lines.filter((l) => l.startsWith('- '));
  const text = message.toLowerCase();
  const said = keyWords(message);
  const fits = skills.filter((l) => {
    const m = /^- ([^:]+):\s*(.*)$/.exec(l);
    if (!m) return false;
    const name = m[1].trim().toLowerCase();
    if (text.includes(name) || text.includes(`/${name}`)) return true;
    const theirs = keyWords(`${name.replace(/-/g, ' ')} ${m[2]}`);
    for (const w of said) if (theirs.has(w)) return true;
    return false;
  });
  return fits.length ? [...head, ...fits].join('\n') : '';
}
