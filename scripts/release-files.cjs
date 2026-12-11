// Prepares a version's installers for its GitHub release, with SHA256SUMS-<version>.txt listing each
// one's SHA-256, and prints the lmzh.app download redirects for that version. Used by the release workflow.
//
//   node scripts/release-files.cjs <version> <folder with the built installers> <output folder>
//   node scripts/release-files.cjs notes <version>       the release notes (its CHANGELOG.md section)
//   node scripts/release-files.cjs redirects <version>   lines for lmzh.app's _redirects file
//
// Files, from 0.2.2 on (0.2.1 and earlier were LMZH-Setup-<version>.exe and so on):
//   LMZH-<version>-windows-x64-setup.exe
//   LMZH-<version>-windows-arm64-beta-setup.exe
//   LMZH-<version>-linux-x64-beta.AppImage
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The kinds of installer, and the short lmzh.app address that always leads to the newest one.
const KINDS = [
  { suffix: 'windows-x64-setup.exe', link: '/download/windows' },
  { suffix: 'windows-arm64-beta-setup.exe', link: '/download/windows-arm64' },
  { suffix: 'linux-x64-beta.AppImage', link: '/download/linux' },
];
const REPO = 'alzh0/LMZH';

/** The kind of installer a file is for this version, or null (another version, a blockmap, anything else). */
function kindOf(name, version) {
  return KINDS.find((k) => name === `LMZH-${version}-${k.suffix}`) || null;
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function prepare(version, from, out) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a version: ${version}`);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const installers = walk(from).filter((f) => kindOf(path.basename(f), version)).sort();
  if (!installers.length) throw new Error(`No installers for ${version} in ${from}.`);
  if (!installers.some((f) => path.basename(f).endsWith(KINDS[0].suffix))) throw new Error(`The Windows x64 installer for ${version} is missing.`);
  fs.mkdirSync(out, { recursive: true });
  const lines = [];
  for (const src of installers) {
    const name = path.basename(src);
    fs.copyFileSync(src, path.join(out, name));
    lines.push(`${sha256(path.join(out, name))}  ${name}`);
  }
  const sums = `SHA256SUMS-${version}.txt`;
  fs.writeFileSync(path.join(out, sums), `${lines.join('\n')}\n`);
  return { files: installers.map((f) => path.basename(f)), sums };
}

/**
 * lmzh.app's download redirects for `version` (Cloudflare Pages _redirects format): each short address
 * goes to that version's file on GitHub, so the website's buttons always give the newest release.
 */
function redirects(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a version: ${version}`);
  const base = `https://github.com/${REPO}/releases/download/v${version}`;
  return [
    `# lmzh.app/_redirects for LMZH ${version}`,
    ...KINDS.map((k) => `${k.link} ${base}/LMZH-${version}-${k.suffix} 302`),
    `/download/checksums ${base}/SHA256SUMS-${version}.txt 302`,
    `/download https://github.com/${REPO}/releases/latest 302`,
  ].join('\n');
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
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'notes') process.stdout.write(`${notes(arg || '')}\n`);
    else if (cmd === 'redirects') process.stdout.write(`${redirects(arg || '')}\n`);
    else {
      const [version, from, out] = process.argv.slice(2);
      const r = prepare(version, from, out);
      console.log(`Prepared ${r.files.length} installers and ${r.sums}.`);
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { kindOf, prepare, notes, redirects, KINDS };
