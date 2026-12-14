<p align="center"><img src="icons/icon.svg" width="96" height="96" alt="The BrewCV icon: a teacup drawn from the letters V and C, with a tea bag tag that holds a pair of braces"></p>

# BrewCV

Fill in your career once, and get a clean, well-laid-out resume for every job you apply to. Write a line as many ways as you like (short for one job, detailed for another, in Spanish, Polish or any of ten languages) and pick the one that fits. BrewCV never writes your bullets for you, and your data never leaves your device.

**[Open BrewCV in your browser →](https://MDomokos.github.io/brewcv/)** &nbsp;·&nbsp; free, no account, works offline &nbsp;·&nbsp; or [download the desktop app](#download)

<table>
<tr>
<td align="center"><img src="docs/intro/one-file.webp" width="360" alt="Old resumes gathered into one career.json file"><br><b>Bring it all in</b></td>
<td align="center"><img src="docs/intro/versions.webp" width="360" alt="Lines flying from the file onto a page, and another wording of a line swapped in"><br><b>Pick the wordings</b></td>
</tr>
<tr>
<td align="center"><img src="docs/intro/looks.webp" width="360" alt="The same resume in another look, language and paper size"><br><b>Same words, any look</b></td>
<td align="center"><img src="docs/intro/many-resumes.webp" width="360" alt="A stack of resumes, one per job, each sent as PDF, web page, text or JSON Resume"><br><b>One resume per job</b></td>
</tr>
</table>

<table><tr>
<td align="center"><img src="docs/intro/example-1.webp" width="175" alt="A one-page resume in English with yellow highlights"><br><b>One page</b></td>
<td align="center"><img src="docs/intro/example-2a.webp" width="175" alt="The first page of a two-page resume in a serif look, key words in bold"><br><b>Two pages</b></td>
<td align="center"><img src="docs/intro/example-3a.webp" width="175" alt="The same resume in German, one of three languages it is saved in"><br><b>One resume, three languages</b></td>
<td align="center"><img src="docs/intro/example-4.webp" width="175" alt="A one-page resume in Spanish in two columns: the jobs on the left, the skills, patent, education and languages in a column on the right"><br><b>Two columns</b></td>
</tr></table>

All four come from one example career (a fictional person).

## Why BrewCV

Looking for work is stressful enough. BrewCV tries not to add to it.

- **Free, for good.** Nobody should have to pay to apply for a job, or to show themselves at their best. No subscription, no paid templates, no "upgrade to download your PDF".
- **Calm.** Warm colours, and a small garden that grows on your desk while you take a break ([more below](#tea-to-unwind-coffee-to-focus)).
- **It always looks good.** Every resume's look is a finished design, with margins, spacing and type set for you. Change the fonts, colours and spacing, or use one column or two, and the layout holds. Nothing jumps or breaks as it does in Word. If the page runs long, **Fit** trims it by choosing shorter wordings you wrote. You won't end up with a messy resume.
- **Any language.** Keep each line in as many of the ten languages as you need, and print a resume in any of them. A line you haven't translated yet is marked, so you can spot it.

## The idea

Most people end up with ten near-identical Word files, one per application, each a little out of date. BrewCV replaces them with:

- **One career record.** Every claim, written once.
- **Several versions of each line.** A short one, a long one, one with numbers, and any of them in any of the ten languages. They are all yours.
- **A resume is just a selection.** It says which lines are in and which version each one uses. Fix a wording once and every resume that uses it is offered the update.

**Fit** fills the page for you, but only by choosing among versions you already wrote: a shorter one here, a bullet left out there. It never rewrites anything, and it tells you what it changed.

## Your files stay your own

- **Nothing is uploaded.** No account, no server, no tracking. The page tells your browser to refuse any request to another address, and you can [watch the network tab yourself](docs/PRIVACY.md).
- **Plain files, standard format.** Everything is [JSON Resume](https://jsonresume.org/schema) with versions and languages added. Open it in any editor, today or in twenty years. It's [file over app](https://stephango.com/file-over-app).
- **One-file backup.** *⋯ › Back up* downloads your record and every saved resume as a single file. Chrome and Edge can also mirror them to a folder on your disk.
- **Every change is undoable, and history is yours.** 200 undo steps, plus a checkpoint before any import or merge that you can compare, restore or download.
- **Export anywhere.** PDF, a self-contained HTML page, plain text for ATS, JSON Resume.

<details>
<summary><b>How privacy is enforced, not just promised</b></summary>

- Your record lives in your browser's storage on this device and is saved on every change. Browser storage can be cleared, so back up.
- The only requests the page makes are for its own code, fonts and the example. Whoever hosts it sees that you opened it, as with any site. Nothing goes back.
- A content-security rule in the page limits connections to its own address, so even a bug could not send your data elsewhere.
- [docs/PRIVACY.md](docs/PRIVACY.md) has click-by-click steps for Chrome, Brave, Edge, Firefox and Safari.
- BrewCV is [AGPL-3.0](LICENSE) free software, so you can read exactly what it does.

</details>

<details>
<summary><b>How versions work</b></summary>

- A line can have many versions (v1, v2, v2.1…), each in as many of the ten languages as you like. Each version says which of your saved resumes print it.
- Each saved resume stores only *which* version of each line it prints, plus layout settings. Edit on the page and the change is kept on that resume, and you choose whether to save it as a new version or update the old one.
- Start a new resume from the saved one most like the job, by role and company, and adjust it on the page.
- A line with no translation prints in English, outlined, so you can spot it.
- Import a file edited elsewhere, by hand or by an AI, and the changes arrive as new versions after a **merge preview**. Nothing is overwritten.

Details: [docs/ARCHIVING.md](docs/ARCHIVING.md).

</details>

## What you get

- **Edit on the page.** Click a bullet, click again, and write it where it prints.
- **Look.** Letter or A4, one page or several, one column or two, six looks with settings for section style, fonts, text size, density and colour (a screen shade and a highlighter-ink shade for print), and importable themes. Export for a screen, for printing, or in black and white to go over with a highlighter pen. Photos are cropped to 35 × 45 mm for countries that expect one.
- **Ten languages** in the app and in every line: English, German, French, Spanish, Italian, Portuguese, Dutch, Polish, Czech, Hungarian.
- **A coding agent can tailor for you.** [AGENTS.md](AGENTS.md) walks an agent from a job ad to a PDF using only your existing wordings. It picks, and never writes, unless you ask.
- **Desktop app (experimental)** for Mac, Windows and Linux: it saves PDFs directly and links a folder. See [Download](#download).

## Tea to unwind, coffee to focus

The app asks what you're drinking and keeps your answer (Shift+F switches in place). Each drink has a light and a dark look. The printed resume is the same in both.

<table>
<tr>
<td align="center" width="50%"><img src="docs/intro/tea-garden.webp" alt="A few leaves and a ladybug resting on the bamboo mat beside the corner of a resume"><br><b>Tea: a garden while you rest</b></td>
<td align="center" width="50%"><img src="docs/intro/coffee-focus.webp" alt="The coffee workspace: a plain graph-paper mat beside the same resume, with nothing moving"><br><b>Coffee: just the work</b></td>
</tr>
</table>

Writing a CV is slow, and it's easy to stare at it for an hour. **Tea** is there to take the edge off. When you stop typing, leaves and petals drift onto the bamboo mat, rain leaves wet spots, and a ladybug or a snail wanders through. Nothing moves while you work, nothing is saved into your resume, and a click or key press sweeps it away. **Coffee** is for getting it done: monospace type, square corners, no shadows and no garden. The garden is off with reduced motion, on a phone, and with *Garden while you rest* in Settings.

## Download

**In your browser (the main version).** Open **[MDomokos.github.io/brewcv](https://MDomokos.github.io/brewcv/)**. Nothing to install. To keep it on your computer and use it offline, choose your browser's *Install app* (Chrome, Edge) or *Add to Dock* (Safari). Your work is kept in this browser on this computer, so download a backup now and then (*⋯ › Back up*).

**Desktop app (experimental).** Go to the [latest release](https://github.com/MDomokos/brewcv/releases/latest) and download, under *Assets*, the file for your computer:

| Your computer | Download | The first time you open it |
|---|---|---|
| Mac with Apple silicon (M1 or newer) | `BrewCV-macos-arm64.dmg` | Drag BrewCV into Applications and open it, then System Settings › Privacy & Security › *Open Anyway* |
| Windows 10 or 11 | the file ending in `x64-setup.exe` | If Windows warns you: *More info* › *Run anyway* |
| Linux | `BrewCV-x86_64.flatpak` | Open it with your software centre |

The warnings appear because the app isn't signed by Apple or Microsoft, which costs money every year; the files are the ones built from this repository. There is no build for Intel Macs yet: use the browser. The Mac and Windows apps update themselves. On Windows, `brewcv.exe` runs BrewCV without installing it, but never updates.

## Getting started

1. Open **[the app](https://MDomokos.github.io/brewcv/)**, or the desktop app.
2. Choose how to begin:
   - **Start from scratch:** about five minutes of questions.
   - **Bring in your old resumes:** PDF, Word and other files, a JSON Resume or a backup. The newest becomes your career, and the older ones offer what they add, in a preview where you choose what to keep ([more](docs/IMPORT.md), also with an AI assistant).
   - **Try the example:** a made-up person with sixteen resumes in ten languages. Any resemblance to a real person is coincidental.

Press **?** for keyboard shortcuts. On a phone you can view resumes and pick versions; editing needs a larger screen.

<details>
<summary><b>Compared with other tools</b></summary>

Most tailoring tools change your wording with an AI. BrewCV only picks from wordings you wrote.

| Tool | What it does with your wording | Where it runs |
|---|---|---|
| [Teal](https://www.tealhq.com) | Switch items on or off per resume; AI offers rewrites. | Hosted, paid plan. Your data is on their servers. |
| [Resume Matcher](https://github.com/srbhr/Resume-Matcher) | An AI model rewrites your bullets to fit a job ad. | Open source; you run a server and connect a model. |
| [Reactive Resume](https://github.com/AmruthPillai/Reactive-Resume) | One wording per item; AI tailors a copy. | Open source, self-hosted with Docker and a database. |
| [career-ops](https://github.com/santifer/career-ops) | A coding agent writes a tailored CV from your notes. | Open source; an agent plus your files. |

BrewCV has no server, account or API key. What the others have that it doesn't: cover letters, Word export and application tracking.

</details>

<details>
<summary><b>Other ways out: Figma and JSON Resume themes</b></summary>

**Figma (one way).** *Export › HTML page*, then run the **html.to.design** plugin in Figma and paste the file. Changes in Figma don't come back; for colours and type use the theme route in [`figma/README.md`](figma/README.md).

**JSON Resume community themes.** *Export › JSON Resume*, then:

```
npm install -g resumed
npm install jsonresume-theme-even
resumed render resume.json --theme jsonresume-theme-even
```

You lose Fit, page control, the photo and other languages (only the resume's own language is exported). Check each theme's licence before publishing.

</details>

<details>
<summary><b>Make your own theme</b></summary>

A theme changes colour, type and spacing, never the layout. Make one from a tokens file, in Figma, in CSS, or with an AI's help. See [docs/THEMES.md](docs/THEMES.md) and [docs/THEME-DESIGN-RULES.md](docs/THEME-DESIGN-RULES.md).

</details>

<details>
<summary><b>Translations need native speakers</b></summary>

English is the original. Nine of the ten interface languages were machine-written and are marked as such in the app. To correct one, you need only Node:

1. `node scripts/i18n-review.mjs de` (or `fr`, `es`, `it`, `pt`, `nl`, `pl`, `cs`, `hu`) writes a spreadsheet to `out/i18n-review/de.csv`. Fill in the *corrected* column.
2. `node scripts/i18n-review.mjs --apply out/i18n-review/de.csv` writes the corrections into `src/i18n/de.js`.
3. Open a pull request, or attach the spreadsheet to an issue.

</details>

<details>
<summary><b>Run it yourself</b></summary>

There's nothing to build: plain HTML, CSS and JavaScript, no framework, no dependencies. Serve the folder over HTTP:

```
python3 -m http.server 8000     # then open http://localhost:8000/
npx serve                       # if Node is closer to hand
```

Browsers won't load ES modules from `file://`. An exported HTML resume has no script, so it opens from disk anywhere. To host a copy, fork the repo and enable GitHub Pages with *GitHub Actions* as the source; `.github/workflows/pages.yml` publishes on every push to `main`. Desktop builds are described in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#desktop-build-macos-preview).

</details>

## Contributing

Pull requests and translation fixes are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Why the name

"CV" is the word for a resume in all ten of the app's languages. And you brew a fresh one from the same record for each job, the way you'd steep the same tea for a different cup.

## Acknowledgements and license

- [JSON Resume](https://jsonresume.org) (MIT): the schema's field vocabulary and date format.
- [Resume Matcher](https://github.com/srbhr/Resume-Matcher) (Apache-2.0): the idea of reporting job-ad keywords your resume doesn't cover, reimplemented from scratch with no network calls and no LLM.
- [OpenResume](https://github.com/xitanggg/open-resume) by Xitang Zhao (AGPL-3.0): `src/parse/` is a port of its resume parser, which finds the lines, sections and fields in the text of a resume file. Each ported file says which of its files it came from.
- [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla (Apache-2.0): `vendor/pdfjs/` holds a pinned release (its legacy build, for older web views), which reads the text, positions and fonts of a PDF when you open one. It is the only code the app takes in as it is.
- The fonts in `fonts/`, self-hosted and redistributed under the SIL Open Font License 1.1 (each licence is in `fonts/OFL-*.txt`): [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) (the Hanken Grotesk Project Authors), [Fira Code](https://github.com/tonsky/FiraCode) (the Fira Code Project Authors, after Fira Mono), [Source Serif 4](https://github.com/adobe-fonts/source-serif) and [Source Sans 3](https://github.com/adobe-fonts/source-sans) (Adobe, as packaged by Fontsource), and [IBM Plex Sans and IBM Plex Mono](https://github.com/IBM/plex) (IBM Corp.).
- [Syncthing](https://syncthing.net) (MPL-2.0) and [Automerge](https://automerge.org) (MIT): the merge of two copies of a record, with a version vector for each object, follows the approach of both; no code was taken from either.
- [Design Tokens Community Group](https://www.designtokens.org) format: themes are read and written in the published token format; no code taken.
- [Tauri](https://tauri.app) (Apache-2.0 or MIT): the desktop build wraps the app in a system web view; it is built with Tauri's crates, none of which is copied into this repository.

No other code from other projects is copied. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#prior-art-and-what-was-taken-from-it).

Copyright (C) 2026 the BrewCV contributors. BrewCV is free software under the [GNU Affero General Public License](LICENSE), version 3 or later. If you run a modified copy as a network service, you must offer its users your source. The fonts in `fonts/` are under the SIL Open Font License, not the AGPL (see above).
