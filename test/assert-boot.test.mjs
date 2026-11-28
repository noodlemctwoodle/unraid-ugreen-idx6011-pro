#!/usr/bin/env node
/*
 * test/assert-boot.test.mjs
 *
 * Regression test for the syslinux step of src/assert-boot.sh: the default
 * "Unraid OS" append line must be rewritten on a CRLF syslinux.cfg too, and the
 * kernel parameters already on that line (for example pcie_aspm=off) must survive.
 *
 * Run:  node test/assert-boot.test.mjs
 *       ASSERT_BOOT=/path/to/assert-boot.sh node test/assert-boot.test.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = readFileSync(process.env.ASSERT_BOOT || 'src/assert-boot.sh', 'utf8');
const from = script.indexOf('# --- 1.');
const to = script.indexOf('# --- 2.');
if (from < 0 || to < from) {
  console.error('FAIL: cannot find the syslinux section in assert-boot.sh');
  process.exit(1);
}
const section = script.slice(from, to);

const config = (append, eol) => [
  'default menu.c32',
  'menu title Lime Technology, Inc.',
  'prompt 0',
  'timeout 50',
  'label Unraid OS',
  '  menu default',
  '  kernel /bzimage',
  `  append ${append}`,
  'label Unraid OS GUI Mode',
  '  kernel /bzimage',
  '  append initrd=/bzroot,/bzroot-gui',
  'label Unraid OS Safe Mode (no plugins, no GUI)',
  '  kernel /bzimage',
  '  append initrd=/bzroot unraidsafemode',
].join(eol) + eol;

function run(before, overlayStaged) {
  const root = mkdtempSync(join(tmpdir(), 'assert-boot-'));
  try {
    mkdirSync(join(root, 'boot/syslinux'), { recursive: true });
    writeFileSync(join(root, 'boot/syslinux/syslinux.cfg'), before);
    if (overlayStaged) writeFileSync(join(root, 'boot/bzroot-wakefix'), '');
    const rooted = section.replace(/(?<=[\s='"])\/boot\//g, `${root}/boot/`);
    execFileSync('bash', ['-c', rooted], { stdio: 'ignore' });
    return readFileSync(join(root, 'boot/syslinux/syslinux.cfg'), 'utf8');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const fails = [];
const check = (name, got, want) => {
  if (got !== want) fails.push(`${name}\n  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}`);
};

const WAKE = 'initrd=/bzroot,/bzroot-wakefix';

check('CRLF config: overlay initrd added, pcie_aspm=off and CRLF kept',
  run(config('pcie_aspm=off initrd=/bzroot', '\r\n'), true),
  config(`pcie_aspm=off ${WAKE}`, '\r\n'));

check('LF config: overlay initrd added, pcie_aspm=off kept',
  run(config('pcie_aspm=off initrd=/bzroot', '\n'), true),
  config(`pcie_aspm=off ${WAKE}`, '\n'));

check('CRLF config with a plain initrd gets the overlay initrd',
  run(config('initrd=/bzroot', '\r\n'), true),
  config(WAKE, '\r\n'));

check('overlay removed: back to the plain initrd, pcie_aspm=off kept',
  run(config(`pcie_aspm=off ${WAKE}`, '\n'), false),
  config('pcie_aspm=off initrd=/bzroot', '\n'));

const done = config(`pcie_aspm=off ${WAKE}`, '\r\n');
check('a config that is already right is left byte for byte alone', run(done, true), done);

if (fails.length) {
  console.error(`FAIL: ${fails.length} check(s)\n` + fails.join('\n'));
  process.exit(1);
}
console.log('assert-boot syslinux step: all checks passed');
