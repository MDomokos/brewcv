// Draws the macOS disk image's window background (src-tauri/macos/dmg-background.html) to src-tauri/macos/dmg-unsigned.tiff and
// dmg-signed.tiff, each a 1x and a 2x picture in one file, as Finder wants them. Run it on a Mac after changing the page (needs Playwright and
// a Chromium: CHROME_PATH) and commit the two files; CI only uses them.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowser } from './export-pdf.mjs';

const DIR = new URL('../src-tauri/macos/', import.meta.url);
const tmp = mkdtempSync(join(tmpdir(), 'dmg-bg-'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || findBrowser() });
try {
  for (const v of ['unsigned', 'signed']){
    const shots = [];
    for (const scale of [1, 2]){
      const page = await browser.newPage({ viewport: { width: 660, height: v === 'signed' ? 290 : 370 }, deviceScaleFactor: scale });
      await page.goto(`${new URL('dmg-background.html', DIR)}${v === 'signed' ? '?signed' : ''}`);
      await page.evaluate(() => document.fonts.ready);
      const out = join(tmp, `${v}@${scale}x.png`);
      await page.screenshot({ path: out });
      await page.close();
      shots.push(out);
    }
    execFileSync('tiffutil', ['-cathidpicheck', ...shots, '-out', new URL(`dmg-${v}.tiff`, DIR).pathname], { stdio: 'inherit' });
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log('wrote src-tauri/macos/dmg-unsigned.tiff and dmg-signed.tiff');
