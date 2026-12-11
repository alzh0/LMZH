// Prepares a version's installers for its GitHub release: each file twice, with the version in its name
// (LMZH-Setup-0.2.1.exe) and without (LMZH-Setup.exe), so a fixed link such as
// https://github.com/alzh0/LMZH/releases/latest/download/LMZH-Setup.exe always gives the newest one,
// plus SHA256SUMS-<version>.txt listing every file under both names. Used by the release workflow.
//
//   node scripts/release-files.cjs <version> <folder with the built installers> <output folder>
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/** The name without the version: LMZH-Setup-0.2.1-arm64-beta.exe -> LMZH-Setup-arm64-beta.exe. */
function versionless(name, version) {
  // A fixed pattern, with the version compared as plain text (never turned into a pattern itself).
  const m = /^(LMZH(?:-Setup)?)-(\d+\.\d+\.\d+)((?:-[A-Za-z0-9_]+)*)\.(exe|AppImage)$/.exec(name);
  return m && m[2] === version ? `${m[1]}${m[3]}.${m[4]}` : null;
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function prepare(version, from, out) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a version: ${version}`);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const installers = walk(from).filter((f) => versionless(path.basename(f), version)).sort();
  if (!installers.length) throw new Error(`No installers for ${version} in ${from}.`);
  fs.mkdirSync(out, { recursive: true });
  const lines = [];
  for (const src of installers) {
    const name = path.basename(src);
    const plain = versionless(name, version);
    fs.copyFileSync(src, path.join(out, name));
    fs.copyFileSync(src, path.join(out, plain));
    const sum = sha256(path.join(out, name));
    if (sha256(path.join(out, plain)) !== sum) throw new Error(`The copy of ${name} differs from it.`);
    lines.push(`${sum}  ${name}`, `${sum}  ${plain}`);
  }
  const sums = `SHA256SUMS-${version}.txt`;
  fs.writeFileSync(path.join(out, sums), `${lines.join('\n')}\n`);
  return { files: installers.map((f) => path.basename(f)), sums };
}

/** The release notes for `version`: its section of CHANGELOG.md (from "## <version>" to the next "## "). */
function notes(version, changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8')) {
  const lines = changelog.split(/\r?\n/);
  const head = `## ${version}`;
  const start = lines.findIndex((l) => l.startsWith(head) && (l.length === head.length || /\s/.test(l[head.length])));
  if (start < 0) throw new Error(`CHANGELOG.md has no "## ${version}" section.`);
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

if (require.main === module) {
  if (process.argv[2] === 'notes') {
    try { process.stdout.write(`${notes(process.argv[3] || '')}\n`); } catch (e) { console.error(e.message); process.exit(1); }
    return;
  }
  const [version, from, out] = process.argv.slice(2);
  try {
    const r = prepare(version, from, out);
    console.log(`Prepared ${r.files.length} installers (each also without its version) and ${r.sums}.`);
  } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { versionless, prepare, notes };
