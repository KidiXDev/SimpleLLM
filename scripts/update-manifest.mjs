import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The updater looks for `<os>-<arch>-<package>` first. Only .tar.gz installs use plain `linux-x86_64`.
const PLATFORMS = {
  'windows-x86_64': '-setup.exe',
  'linux-x86_64-appimage': '.AppImage',
  'linux-x86_64-deb': '.deb',
  'linux-x86_64': 'simplellm_linux_x86_64',
  'darwin-aarch64': '.app.tar.gz',
  'darwin-x86_64': '.app.tar.gz',
}

const [dir, tag, repository, notesFile] = process.argv.slice(2)
if (!notesFile) throw new Error('Usage: update-manifest.mjs <dir> <tag> <owner/repo> <notes file>')

const files = readdirSync(dir)

function platform(suffix) {
  const matches = files.filter((name) => name.endsWith(suffix))
  if (matches.length !== 1) throw new Error(`Expected one file ending in ${suffix}: ${matches}`)
  const [name] = matches
  return {
    signature: readFileSync(join(dir, `${name}.sig`), 'utf8').trim(),
    url: `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(name)}`,
  }
}

const manifest = {
  version: tag.replace(/^v/, ''),
  notes: readFileSync(notesFile, 'utf8').trim(),
  pub_date: new Date().toISOString(),
  platforms: Object.fromEntries(
    Object.entries(PLATFORMS).map(([target, suffix]) => [target, platform(suffix)]),
  ),
}
writeFileSync(join(dir, 'latest.json'), JSON.stringify(manifest, null, 2))
