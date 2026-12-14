# Changelog

## Unreleased

- **The language button by the resume's name looks like a button,** with a globe; the duplicate count left the name card (the name window still lists duplicates).
- **The Mac and Windows apps update themselves:** on its first start the app asks whether to check for updates when it starts; Settings has the same switch, Check for updates and Update and restart. It contacts nothing until you say yes or press the button, and installs only an update signed by BrewCV. Install this version by hand once; later ones arrive in the app.
- **Two columns on one page:** in Look, Layout puts the short sections in a side column beside your jobs (right or left, narrow or wide, a hairline, space or a panel between), arranges them for you, and lets you drag or move one to the other column with ← →; after Fit, BrewCV may offer one column, two, or the next spacing when that fills the page better; Section marks sets the line above each section.
- **The Mac disk image shows how to install BrewCV:** drag it into Applications, then the one-time Open Anyway step macOS asks for while the app isn't signed with an Apple Developer ID.
- **Each download has a SHA-256 checksum on its release page** (`SHA256SUMS-macOS.txt`, `-Windows`, `-Flatpak`), to check a copy is the one that was built.
- **The old phone layout is gone:** a window under 720 px wide says to make it wider (a phone, to use a computer or a tablet), with the app already laid out behind the note, so it is there the moment the window is wide enough.
- **The Outline lines up:** sections that are always on show a tick, and every section name starts in the same place.
- **A clearer Library toolbar** that fits smaller windows: buttons shrink to icons instead of the bar spilling onto more rows, and the search text is never cut off. On an upright tablet the list no longer runs under the side tabs.
- **A look with no columns says so in Layout,** with the button to switch to B2 Marker; the Helix example now opens in B2 Marker.
- **A tablet held upright puts the page on top** and the whole sidebar under it as a panel: the tabs, undo and redo in a slim column at the right, the zoom at the left, and the panel folds down while you type.
- **The zoom bar is a light glass** over the page everywhere; press the percentage to see the whole page again, and Actual size is a ruler.
- **A quieter start screen:** one paper card with the language menu, Tea or Coffee and light or dark on top; Bring in your old resumes is the one filled way in, Start from scratch and Try it with an example are links; three resumes sit on a dark board, and See how it works opens a tour that plays by itself; Yours to keep is under More, and Why JSON? is now Why one file?
- **See what you can build** on the start screen shows example resumes: one page, two pages, one resume in three languages, another look.
- **Open or import is two numbered steps:** 1, your old resumes, with how to save a Google Doc as Word; 2, optional, your own AI assistant (BrewCV has none), folded until step 1 is done, its parts a, b and c each with their own button or box.
- **A first import is titled Check what BrewCV found** and its button says Put these into BrewCV, instead of "Keep the files, add nothing"; lines it couldn't place say you can leave them.
- **The Done screen leads with Save to file and the assistant step;** undoing the import and checking a saved copy wait under More.
- **An assistant's text is checked against your old resume:** pasted before any, it says to import those first; checked, it is only added, never replaced, with one count of lines to check.
- **Merging shows a new wording beside yours,** "Yours now" and "Adds", instead of crossed-out words that looked like deletions, says what to tick, and gives kept rows a tick.
- **Plainer words on Open or import:** the paste box is for what an assistant gave you, notes say Undo instead of Ctrl+Z, and Coffee shows the instructions in the plain face.
- **Adding a JSON Resume to your career brings its schools, languages, certifications, projects and new skills groups too,** each ticked or unticked in the merge preview like its other lines; before, only contact details, summary, jobs and skills came across.
- **Certifications in an opened JSON Resume print,** as one added in Career does, instead of being kept only for export.
- **Pasting a whole chat reply into Open or import works:** BrewCV takes its first JSON code block, so the text and fences around it no longer make it read as a resume's text.
- **A JSON Resume an assistant made from your old resume no longer warns that it is one-way;** the warning stays for one exported from BrewCV.
- **[An import skill for AI assistants](docs/import-skill/SKILL.md):** give a chat its link and it turns your old resumes into blocks BrewCV checks word by word, then interviews you for what they left out.
- **[docs/IMPORT.md](docs/IMPORT.md): bringing old resumes in, step by step,** from Word or Google Docs, on a computer or a tablet, with an AI assistant or without.
- **On a tablet the app opens as on a computer:** a narrow Split View or Slide Over asks for a wider window, and the on-screen keyboard no longer brings that note up.
- **A line written on the page stays above the on-screen keyboard;** on a touch screen the zoom bar stays, fields no longer make iOS zoom in, and small controls take a bigger tap.
- **Writing tools under the editor card while a line is written on the page:** Highlight, Line break and Done, so a touch screen can do what only the keyboard could.
- **A finger dragged on the page moves the view,** two fingers carry it as they pinch, and pressing Content again goes back to the Outline.
- **On a touch screen, what showed on hover is there from the start** (a version's Compare and Delete, a word's delete), New resume's Create stays in reach, and notes name the Undo button (⌘Z on a Mac) instead of Ctrl+Z.
- **Fixes:** New section opens Career's + Add again; the saved resumes' Duplicate button is readable; the example's notes point to the ? menu; one duplicate reads "1 resume looks like a duplicate".

## 1.11.0 - 2026-12-01

- **In the Mac desktop app nothing sits under the window buttons any more,** and the Library's Add files and the buttons beside it take a click anywhere on them, not only at their bottom edge.
- **On a squarish window the start screen puts its words above the story instead of beside it,** so the story draws about a third larger; elsewhere it sits in the middle of its board rather than at the top.
- **On a phone, or in a window under 720 px wide, BrewCV shows a full-screen note to open it on a computer or a tablet** instead of the app, which doesn't work there yet; widen the window and the app is back.
- **Live review, in the Mac desktop app (not yet tried on Windows):** start one from the menu and share a link with people on your network or tailnet. Viewers watch your screen in their browser; suggesters propose changes to the resumes you share, and you see only the words that changed, watch each change play on the page, and take or reject it as it arrives.
- **The Look tab fits on one screen:** its settings sit in sections that open one at a time, each closed one saying what it holds; every choice is drawn as what it does, and pointing at one shows it on the page before you click.
- **The backup button on Export reads Save:** "Save to file" was cut short in eight languages; the box around it already says what is saved and where.
- **Moving between Career and the Library is quicker:** the Library shows about a quarter sooner, Career about a tenth.
- **A long Library opens faster:** only the cards near the view build their pictures, the rest arrive as you scroll to them, and an edit redraws only the pictures it changes.
- **Every edit is quicker with many saved resumes:** the check for a duplicate resume runs only when a resume turns up, not on each change (about 7 ms a change instead of 43 with 64 resumes).
- **Portfolio lines tick and drag in the Record list like Languages and Skills do:** each link is a row; the order is per resume.
- **Links can print as links:** a Links setting in Design (Plain, Below the header or Everywhere) colours and underlines them, so a digital PDF shows what is clickable.
- **A QR code beside the Portfolio section:** pick any link in a term/value section and it gets a QR code next to the list, in a square, dotted or rounded shape, in ink or the accent, in three sizes.
- **A file changed in the linked folder by another program shows up in the open app within seconds,** with no click and nothing taken from a field you are typing in.
- **Certifications can print one per line with their issuer, and close with a text of your own:** a per-resume setting in Design.
- **Resizing the window no longer zooms a zoomed page in or out by many times:** the page keeps the zoom it had, relative to the page fitted to the window.
- **A line that another printed line already says is no longer ticked for nothing:** its box is greyed, names the line that says it, and opens that line's other wordings.
- **Web and email addresses written in a line are links by themselves** in the PDF and the HTML page; a link added by hand still wins, and product names like Node.js stay words.
- **Page numbers on resumes over one page: Full, Minimal or Off,** in Design under Paper and pages; the last line of a full page now stays clear of the page number.
- **JSON Resume says it is one-way:** its export card and its import screen say it holds only the printed text, and point to Save in Export for moving or sharing your work in BrewCV.

## 1.10.2 - 2026-11-13

- **Wider margins on large screens:** the sidebar and the pages keep further from the window's edge from 1280 px wide (32 px at 1920, 48 at 2560).
- **Duplicate resumes are noted and merged as one:** identical ones say so with proof, a language pair asks to merge, a merged-away resume can be restored, and a big change from another device is reviewed before it is applied (Accept, or a four-step Reject). Every list shows a resume's languages (EN/HU).
- **More duplicates are found:** the same lines in another look (merge keeps the first look and names what it drops), language versions with no company (matched by content), the same resume saved with another language open, and resumes that differ only in layout or in a few lines' wording (with the choice of wording). A different layout is no longer called identical.
- **Duplicates are managed on the Resumes screen,** in the cards and the list: a caption under each card or row with one main button (Merge) and Compare, pair markers (1A, 1B) that light both resumes when a note is hovered, and a Show merges filter that lists the pairs together, a banner with the count, the Merged away list, and every language of a resume (EN/HU); the name card shows the count.
- **A device with an older app, or a newer one, is no longer trusted silently:** a newer build's device file is left alone until this app is updated, and an older build's changes are listed before they are applied.

## 1.10.1 - 2026-11-05

### Tea garden
- **Everything in the garden is drawn to the page's scale,** so leaves and creatures keep their size on any screen.
- **One light for the whole garden:** every shadow falls the way the page's own does, and a leaf on top of another casts a soft shadow on it.
- **Leaves rest more naturally:** they overlap a little instead of pushing each other, flutter gently when brushed, and fade into the mat by colour while you work.
- **A click or a key is a puff of air** that blows the leaves off every page, each by its own side, never across the next page.
- **Leaves on the page ride along as it zooms,** and nothing vanishes while it is still in view.
- **A snail comes out after rain:** it meanders and turns in curves, leaves a glistening trail, and never crawls onto the page.
- **The snail draws in its eyes as you come near and hides in its shell at a touch;** shut, it can be nudged, and it peeks out eyes first.
- **A startled ladybug flies off,** and the butterfly is smaller, with its antennae under its wings.
- **Showers are a little heavier,** and the garden spans the whole window, under the sidebar too.

## 1.10.0 - 2026-11-05

### Name card and resumes
- **A new name card:** it shows the resume's position, workplace and language.
- **A name window rolls down from the card:** rename the resume (with a reminder to duplicate it first for a new job), see its languages, and switch to your other resumes.

### Languages
- **A resume keeps the same lines in every language:** switching language prints the matching version of each line.
- **A line can use its own version in one language** and be brought back in line later; a small tag shows what each other language uses.
- **Mark as read** clears the review mark on a machine-made wording, and so does saving your own edit over it.

### Career
- **Your whole career in one scroll:** About you, the timeline and Skills & credentials, each edited right where it is.
- **Career has its own language, and its sidebar maps what is written, missing or waiting for review;** click a mark to open that text.
- **Export your career** as career.json or a JSON Resume, or copy it as text for an AI chat, from the name card.
- **Make your own kinds of entries,** from a preset or from scratch, with their first entry in the same card.
- **Volunteering and Awards** are offered under + Add while you have none.
- **About you takes your profiles and a country code,** so Career covers a full JSON Resume.
- **+ Add opens the new entry right where it will go.**
- **Esc, Cmd+. and the mouse's back button close menus and editors;** only Esc drops an unsaved edit.
- **Smoother scrolling and editing:** the background and fades follow the scroll, and opening a card no longer shifts the timeline.

### Look and feel
- **Selections are marked with a ring or a soft tint.**
- **Headings stay on one line, with the edit pencil right after the name.**

### Fixed
- **Tab names no longer show cut short** while the tabs change.
- **Career's fields and month picker are easy to read in light themes,** and the picker stays open while you scroll.

## 1.9.3 - 2026-11-04

### Changed
- **The tabs above the card ease more calmly:** the open tab grows less and no longer hops or flashes, and the curve at its foot rises with its colour.
- **Place switches are smoother:** the name card eases to its height between Resumes and Career instead of jumping, the sidebar panel fades in with its place, and the garden holds still while a place changes.
- **Place switches do less work:** repeated text matching and month names are cached.
- **Every panel has the same inner spacing,** with its text on the name card's line, and its buttons follow one height scale.
- **Export shows two whole pages side by side** whenever the window has room, and its panel fits without scrolling.
- **Export's panel is the sidebar's width,** using its full height, and widens only when its content would not fit.
- **Export's Download PDF is one big button,** with HTML, plain text and JSON Resume in a quieter row under it.
- **A download lifts the finished pages for a moment,** with a sheen across them, instead of carrying the page away. Nothing moves under reduced motion.
- **Export's formats and "Made for" choices say on hover what each one is good for.**
- **With a linked folder, Export's backup box says the folder already has everything,** and in the desktop app a button opens that folder.
- **Sent it? and the backup each end with a full-width button,** level with each other.
- **The Resumes list is roomier:** larger text and row spacing, bigger file icons, and unticked boxes stay quiet until you reach the row.
- **Scrollbars fit the theme:** a slim thumb with the theme's corners that stops short of rounded edges; the resume preview's sits on the page.
- **The garden keeps moving** when you switch between Content, Look and Export.
- **Export's "Made for" and "Download" boxes have a ? in their corner** that opens a short card on what each choice is good for.

### Fixed
- **The sidebar has its full width from the start;** it no longer widens after the first edit.
- **Export always shows the whole pages,** even after you zoomed in on a line.
- **About you opens with the same top row as every other panel;** the old "Page › Header › Name" chip is gone.
- **The HTML, plain text and JSON buttons fit their names in a narrow panel;** a long name wraps inside its button.
- **Untranslated texts' dashed outlines no longer overlap** after switching language: texts one under another share one box, the others keep a gap, and the corners follow the theme.
- **Content and Look no longer fade out with several resumes ticked,** and clicking one says why it is off.
- **The "Made for" tips open above the choices,** so they no longer merge into the PDF button.
- **Scrollbars stay inside the rounded panels and the Library's pane in Firefox and Mullvad Browser too,** instead of running into the corners.
- **The resume preview's scrollbar ends short of the title above it and the buttons below.**
- **The resume preview shows no line above its first page or under its last,** only between pages.

## 1.9.2 - 2026-11-04

### Changed
- **Resumes has more room:** more space between rounds and cards, no year labels inside a round, and a round's Archive at its right end.
- **The Resumes header is one row when there is room:** the search, how the list is shown, then what makes something new, each group set apart. With less room it is two rows again.
- **The selected resume and its preview read as one:** the selected card wears the accent and points at the preview, which names it at its top.
- **The name card always names the open resume,** with no tag above it. Resumes ticked for Compare still say so.
- **The sidebar is quieter:** no caps labels or dividers in the preview, its facts in one block, and Last changed in the list view.
- **Spacing is even inside every frame:** the Resumes header and list start on one line, the sidebar's text on another, every panel has the same corners, and the preview's buttons are the in-card height.
- **Content and Look start level with the Resumes header's buttons.**
- **Career's cards lie on the mat again,** and the whole page scrolls.
- **The Look sheet is shorter, so less of it hides below the panel:** the templates and the section styles are one row each that scrolls sideways, and the notes under the pickers are tooltips.

### Fixed
- **Content and Look in a folded sidebar's strip open the sidebar again;** the click showed nothing.
- **A sent copy's name in the Library's side panel wraps** instead of being cut off.
- **The "+" under the skills stands clear of the line below,** and it is not shown while a skill group is written.
- **The "+" under a written last line hangs from its job's plate,** where it stood a little inside it.
- **Creatures no longer come in on a part of the mat that is off the screen** when you have zoomed in on the page.

## 1.9.1 - 2026-11-04

### Changed
- **Open or import shows what it takes at a glance:** three steps, one drop zone with Choose files, and the file kinds with the best ones marked. Pasting folds away until you need it, and the app behind is dimmed and blurred.
- **Look and Settings are easier to scan:** one heading style, each setting's label beside its control, tea or coffee and light or dark as switches, and the longer help in tooltips.
- **Career's Whole career and Its picks are told apart better:** Whole career sits in the name card's corner, Its picks is part of the card, and the chosen one is underlined.
- **The sidebar panel keeps a gap above the bar at its foot.**
- **The Library's list reads like a file manager:** one line per resume, its languages in a column, rounds as labelled folders, and attached files marked by type.
- **Resumes sort by date, and every round starts open** unless you fold it. A round's Archive is a small icon.
- **A version's list of resumes is one resume a line, role first.** Hover one to see its page; click it to open that resume at the same line, and Back returns you.
- **When the line you edit leaves the view, the string lets go** and a chip at the edge takes you back to it.
- **Messages appear above the bar at the sidebar's foot,** in the app's own colours, and never cover the page.
- **The garden stays behind the cards** on Resumes and Career.
- **Resumes and Career are each one pane:** the search and tools stay at the top, the list scrolls under them, and the list's column names stay in view.
- **Buttons in one row are one height,** and the panes line up with the sidebar at the top and at the foot.
- **You can close a resume** from its name card to have none open. Undo reopens it.
- **An archived round comes back from the end of the list,** and its own Unarchive button says so.

### Fixed
- **Text fields have the theme's rounded corners** everywhere in Tea.
- **An imported PDF's pages show as they are in browsers that guard against fingerprinting** (Mullvad, Tor), instead of as stripes. There, no thumbnail is stored, and a photo is refused with a note instead of being saved as noise.

## 1.9.0 - 2026-11-04

### Changed
- **The sidebar is laid out by scope.** Your career and Resumes, which cover everything, sit apart from the open resume's Content and Look, which are tabs on its name card, with Export inside it. Each button says by where it sits whether it acts on one resume or on all of them.
- **The rail is gone, so the page has more room.** Saved, undo, redo and the fold share one bar at the sidebar's foot, and BrewCV in it takes you home to Resumes.
- **Everything else is in one ? menu:** the drink, light or dark, settings, the files, the example and Start over. Before, they were split between ⋯ and a ? corner.
- **One editor card follows what you select,** and shows only what that item holds: a section's entries, a job's lines, a line's versions. A string ties it to the item. The page never moves to make room for it.
- **With nothing selected, the card is a map of the page:** each section under the page it prints on, with how full that page is.
- **The card's top row holds the controls** that used to be spread over the page and the panel: the tick, the lock, the versions (hover one to preview it on the page), the order and + New.
- **Adding a job or a section asks once more,** because it changes your career, not only this resume. Turning something off takes the card up a level, so you see where it went.
- **Writing happens in place:** the line you write stands out from its job like a paper cutout, and a click on a heading's words writes them.
- **Career can show only what the open resume prints (Its picks), or your whole career.** A line's wordings stack as cards, and a wording saved from the page says where it went.
- **The word bank always keeps at least about half the window.**

### Fixed
- **A click on a link printed on the page no longer opens it inside the page,** which left the page blank.

### Removed
- **The notes that explain ticks and writing.** Tooltips still say it.
- **Fit in Export.** The page bars and the map already show how full each page is; a phone keeps its Fit.

## 1.8.3 - 2026-11-03

### Changed
- **A resume is named from its position and workplace, with an optional short word:** "Design Engineer, Example Instruments · EU". New resume and Rename ask for those, and the Library list reads the same way: Role, Company, Name.
- **A click in the Library only selects a resume;** Enter, a double click or Open opens it.
- **The Library's side panel shows the selected resume's pages and what its card does not say,** without scrolling: Open and Use for a new job, its language (a switch when it has copies in other languages), when it changed, where it came from and its round, with its sent copies and files folded. The pages grow larger when the pointer rests on them.
- **Undo and redo sit at the foot of the rail.** With the sidebar folded, the rail is two cards: Export, Content and Look at the top, undo and redo at the foot.

### Fixed
- **Long roles and companies in the Library list** wrap instead of being cut off.
- **The version list beside a line being written** is no longer cut off by the sidebar, and a short list shows every number.

## 1.8.2 - 2026-11-03

### Changed
- **Each wording says which saved resumes print it,** folded under the wording until you open it.
- **The Library and the resume switcher group resumes by role.**
- **A new resume starts from the saved one most like the job,** found by the company and role you type.

### Removed
- **Tags, job types and the Tailor row.** Files that have tags keep them unchanged; machine-translated and imported wordings keep their marks.

## 1.8.1 - 2026-11-03

### Added
- **Export is a place of its own:** the Export button on the name card opens it for the open resume, or for every resume ticked in the Library, and several files download as one .zip.
- **The name card is in every place,** and in the Library it names the ticked or selected resumes.
- **The Library can show a list instead of cards,** one row per resume with its sent copies, files and languages folded under it.
- **Drag resumes onto a round, or tick several and move them at once;** a round is renamed in place.
- **Drop skill words on a shelf to move them there.**
- **Zoom the Library and Career** with - and +, or Ctrl and the wheel; the text keeps its size.
- **Esc or a middle click folds the sidebar and fits the whole resume,** two pages side by side when they are large enough.
- **The example shows a full Library:** sixteen resumes, with files, sends, rounds and language copies.

### Changed
- **The editor's tabs are Content and Look,** and every section of the outline folds.
- **One resume in several languages is one item in the Library,** with a chip for each language; its documents sit with it instead of on cards of their own.
- **The Library's header and list bar are split,** with New resume in the bar and what to do with the ticked ones floating at the list's foot.
- **The Library and Career use dark surfaces in dark mode,** and their background scrolls with the list.
- **Archiving is for rounds:** a file in the Library no longer has an Archive button.
- **Import opens as a floating window.**
- **Keyboard shortcuts follow your keyboard layout.**
- **The start screen is calmer and fills a large screen,** with a note under each way in and a language chip that previews the headline on hover.
- **Duplicating a resume says so.**
- **A long "Sent to" line in the name window wraps instead of being cut.**

### Fixed
- **The new round's name field takes typing again.**
- **A sidebar row drawn again under the pointer no longer leaves its highlight on the page.**

## 1.8.0 - 2026-11-02

### Added
- **Open the resumes you already have:** Word (DOCX), ODT, PDF, text, Markdown, web pages, Pages files and LinkedIn exports are read on your device, and nothing is uploaded.
- **What's new lists every line a file would add, and nothing changes until you press the button.** A checkpoint is saved first, and Undo takes the whole import back.
- **A PDF with an unusual layout can be set right by hand:** drag the lines to where the header ends and the columns split, and the page is read again at once.
- **A cover letter goes to the Library, not your career,** with the sentences none of your lines covers listed to place if you want.
- **A JSON Resume made elsewhere is checked word by word against the file it was read from.** A text that isn't there starts unticked, with the file's nearest line beside it; AGENTS.md has a prompt for making one.
- **The Library keeps every imported and exported file beside your saved resumes,** previews PDFs page by page, and can rebuild an old resume as a BrewCV one.
- **Rounds group one period of applying, such as "Spring 2027".** Older rounds fold away, and a round can be archived and brought back.
- **Removing a file or its duplicate copies makes a checkpoint first, and a removed file can be brought back.** An original goes only once Check a saved file has found it in a file you saved.
- **A linked folder becomes your job-search folder:** BrewCV keeps its own files in a BrewCV folder and files your documents in Documents, by search and company. Your own files stay where they are.
- **Files dropped in BrewCV/Inbox are read when you open the app.**
- **Organise the folder moves resume files from elsewhere in it into Documents,** checking each copy before the old file goes, with Undo.
- **Choose where in the linked folder your documents go.** Changing it moves nothing.
- **In the desktop app, Save as PDF opens in the document's own folder.**

### Sync
- **Work on two devices with no connection between them, and bring them together later.** Open one device's saved file on the other and the two careers merge by themselves: every change from either side is kept, what you deleted stays deleted, and when both changed the same line the newer edit wins and the other is listed. Undo brings the other copy back.
- **Or let a sync app you already use carry the linked folder between devices,** such as Syncthing, Dropbox, iCloud Drive or Synology Drive. There is no BrewCV account or server: your career travels only through the tool you chose.
- **Each device writes only its own file in the folder,** so two devices never overwrite each other, even when both were offline and saved at the same time. Whichever order the changes arrive in, every device ends with the same career.
- **The conflict copies a sync app leaves are merged in and cleared away** instead of piling up beside your files. They wait in BrewCV/Deleted for 30 days.
- **A file still arriving waits until it is complete,** and a sync app's temporary and lock files are never read, so a half-synced folder can't damage your career.
- **Changes made to the folder outside BrewCV are picked up:** a file edited, moved, renamed or deleted by you or another program.
- **Two windows on one device take turns writing,** and a window that can't write to the linked folder says so before it asks anything.

### Changed
- **A full browser says so, and nothing is lost:** save to file, then free some space.

### Fixed
- **An opened file can't add links other than web, email and phone ones.**

## 1.7.0 - 2026-11-01

### Added
- **A word bank for skills: every skill word is kept once, and each resume takes the ones it prints.** The bank has its own window; drag a word onto a skill group on the page, and back onto the bank to take it off.
- **Each resume makes its own skill groups on the page,** with a + to add a group or a skill, and Start from a resume copies another resume's groups.
- **Find or add a word shows the words the bank already has, and similar ones, before it adds a new one.**
- **A skill word is translated once, or marked the same in every language like a product name.** The bank's Edit button shows how many words and headings this resume's languages still miss, and a missing word prints in English, outlined in the app, until it is written.
- **Skill group headings are translated in a block of their own, above the words,** each beside its English and marked when this resume prints it.
- **Shelves sort the bank, and Career has a Skill words card with the whole bank.** Move words and shelves there, or let Sort by skill groups make a shelf from each of your skill groups.
- **Deleting a word from the bank first lists the saved resumes that print it,** and Undo brings it back.
- **A coding agent can pick skill words too:** picks.json takes them by id, and claims.mjs lists the bank in the resume's language.

### Changed
- **Skill groups have no versions to manage;** a group is the words it holds.

### Removed
- **Skill sets saved for a tag.** Start a resume's skills from another resume instead.
- **Writing a whole skill group as one block of text.** Add its words from the bank, or one at a time with the + after its last word.

### Fixed
- **Skills export in the resume's language,** in the JSON Resume and plain-text files too, instead of always in English.
- **Importing a JSON Resume keeps skills that have a name but no keywords,** as one group of skills.

## 1.6.2 - 2026-10-24

### Added
- **A resume's language copies stay in step, both ways.** Order, hidden lines, version picks, sections, jobs and the look change in every language, while each copy keeps its own name, paper, text size and one-off texts.
- **A line still to translate shows its number greyed (v5 · EN).** Click it to see the other language's text and what changed, then write yours.
- **A heading, skill group name or line edited in the other language is flagged until you answer it,** and an older translation can be matched to its version.
- **Highlight words on this resume while you write a line.** Hold Alt (or Ctrl+Alt) and drag over words, or press Ctrl/Cmd+Shift+H on a selection; a click on a highlight clears it.

### Changed
- **The zoom bar no longer flashes, and comes up when the pointer nears the bottom centre.** The full-screen bar and the hover hints also ease out more slowly and come back if the pointer returns.
- **Editing a line faintly tints the job or section above it,** so you can see where you are.
- **The middle mouse button drags the page, and a click of it is Fit.**
- **Esc at the page level folds the sidebar and centres the pages.**
- **The page you are not working on stays at full brightness.** The current page has a stronger edge, and the sidebar shades a page that runs under it.
- **Zoomed in, a page can rest as far from the side as from the top,** and a page that fits the window stays in the middle without scrolling.
- **The mat zooms with the page and stays put when you pan.** Zoomed out it shows an edge, a table and things on it, to scale with an A4 sheet; switching Tea and Coffee first zooms back to the whole page.
- **Full screen on the desktop is the window's own, so Esc no longer leaves it.** The top edge brings back a bar with Minimise, Exit full screen and Close.

### Fixed
- **Linux: a touchpad pinch zooms the resume, not the whole app.** Dragging with Space or the middle button is steadier, and moving from one text box to the next is quicker.
- **Trying versions no longer flashes the other page.**
- **A dragged sidebar row follows the pointer and no longer flashes back to where it started when dropped.** The zoom bar's buttons also stay put when you zoom.

## 1.6.1 - 2026-10-24

### Fixed
- **A job can be moved to the top again, and Reset works,** on a resume whose jobs were listed out of your career's order. The move now stays, and "custom" goes when you Reset.

## 1.6.0 - 2026-10-24

The new interface: the sidebar, editing straight on the page, and a new Export screen. This is a pre-release: some bugs are still being fixed.

### Added
- **A finish screen in Export:** the status, the PDF first, the other formats, "Sent it?" and the backup.
- **A Tailor row in the sidebar,** and a "?" corner for help.
- **The sidebar's width can be dragged or folded away** with Ctrl+\.

### Changed
- **A new sidebar:** folder tabs, a visible fold, banded sections and one column of ticks in the Outline, and a clearer lock.
- **Ticks replace the on and off pills,** and switched-off sections, jobs and lines keep their place.
- **Editing on the page is direct:** hover and selection are soft washes, the grip is part of the highlight, and it stays with the page as you move.
- **A dragged block snaps into place with a little lag.**
- **One position chip with a back control,** and the version pill shows the other versions above and below.
- **A job title needs a second click to edit,** and header rows edit in place.
- **Hovering a chip's tick or padlock previews the action on the page.**
- **A sidebar row under the pointer lights its block on the page.**
- **Outline section titles are easier to read in every look.**
- **One set of icons:** one icon for each idea, and delete is an X.
- **One kind of button:** an edge or a fill, never a shadow alone, and one look for delete.
- **The old pills and free drag can be brought back** with `?switches` or `?drag=free` in the address.

## 1.5.2 - 2026-10-22

### Changed
- **On a short window the start screen's column is smaller and no longer scrolls:** Yours to keep shrinks to four icons that open the same notes.

### Fixed
- **Linux: Save as PDF writes the file you chose at the resume's paper size,** with no second print dialog, no footer and no extra blank pages.
- **The start screen's story fits short, tall and ultrawide windows,** instead of being cut off or blown up.
- **The Tea and Coffee switch, the light and dark switch and Why JSON? are flat,** with no shadow that clipped oddly in a small window.

## 1.5.1 - 2026-10-22

### Fixed
- **Linux: dragging and zooming the page is smoother,** with no shadow trails left behind.
- **The bright page is the one you are looking at,** as soon as more of it is in view, and no page is faded when you zoom out to see them all.

## 1.5.0 - 2026-10-22

New looks and settings in the Design view. The new looks are a work in progress: their details may still change, and a resume that uses one may reflow when they do.

### Added
- **Four new looks:** Classic, Classic full width, Timeline and Banner.
- **Settings for each resume's look:** section style, fonts, text size, density, colour and key words. Each look offers only what it can hold, and a resume that changes nothing looks as before.
- **Small sections can be grouped under the one above,** so the colour stays on the main sections.
- **The job title can sit beside your name** in Compact density, to save a line.
- **Export for a screen, for printing or for a highlighter pen.** The pen version prints in black and white with guides to colour in by hand.
- **New built-in fonts:** IBM Plex, Source Serif 4 and Source Sans 3. They work offline.
- **The command-line scripts apply a resume's look,** so a PDF made by an agent matches the app.

### Changed
- **B2 Marker's section labels are plain bold text with a thin line above.** The yellow tabs are now the Marker section style.
- **Tinted tabs and Mono print leave the list of looks.** Resumes that use them look the same, with one button to move to B2 Marker.
- **B2 Marker has fewer type sizes and a narrower left margin.** Saved resumes reflow.
- **A shorter README** that leads with pictures of the start screen.

### Fixed
- **A job moved with the keyboard onto the next page keeps its focus.**
- **The editing chip no longer covers text.**

## 1.4.3 - 2026-10-21

Quiet labels for small sections.

### Added
- **A section can be grouped under the one above it.** It prints a quiet grey label instead of another yellow tab. No existing resume changes.
- **One command adds a built-in look,** and a check keeps looks in step.
- **Every built-in look is checked on one and two pages in A4 and Letter** against written design rules.

## 1.4.2 - 2026-10-21

A Windows build of the desktop app.

### Added
- **A Windows build of the desktop app can be made on GitHub.** It is not code-signed and has not been run on a Windows PC yet.

## 1.4.1 - 2026-10-21

The page appears sooner.

### Fixed
- **The page appears before the app's scripts arrive,** so a slow connection no longer shows a blank page for long.

## 1.4.0 - 2026-10-21

The start screen tells its story on a framed board.

### Changed
- **The start screen's story is a framed board with a big picture for each step.** It plays by itself, and a control moves between the four steps. The words are in all ten languages; the nine besides English are machine-written and marked for review.
- **The Tea and Coffee cups come alive when pointed at.**
- **The start screen's buttons lean toward the pointer, and the Tea tag hangs on a string.** They stay still with reduced motion.
- **"Yours to keep" is four short lines, and "Why JSON?" is a pill.** Each opens its sentence in a small popover.
- **The three ways in are one small line each,** told apart by their shape.
- **The start screen's header has Tea, Coffee, light and dark switches.**
- **The career file starts level with the ways-in card.**

### Fixed
- **The language question has a gap above and below its card.**
- **The stack of resumes is no longer cut off by an invisible line.**
- **The stack no longer blinks** when a resume joins or two swap places.

## 1.3.0 - 2026-10-17

Edit on the page, locks, the Review list, and three places.

### Added
- **Every text on the page is written where it is printed.** Click a heading, title, date line, item or header text and type. Some edits print on the page and in the PDF only, for now.
- **Writing on the page is one click,** and what you type stays on this resume. Picking another version sets your edit aside; picking it again brings it back.
- **The version number beside a line lists its versions,** previews them as you point and chooses on a click.
- **A line that exists only on one resume.** Add it with Enter at a job's last line or "+ line". It stays out of the JSON Resume file, and an older app leaves it out.
- **Skills are arranged on the page.** Write group names, drag skills between groups and start from a set per job type or tag. Exports follow, and a resume that uses none of this prints as before.
- **Things on the page move by their grips,** with a preview of where they will land. Esc cancels. Sidebar rows drag too.
- **Lock a line, job, section, heading, skill group or the whole page.** Locked content cannot be edited, moved, switched off, replaced or dropped by Fit. An older BrewCV ignores locks.
- **The Review list.** Save to file first shows your edits. Each can become a version, stay on this resume or go to the record, and newer wording from your other resumes is offered too. Locked lines are never offered and sent copies never change.
- **Every action has its inverse where it was done.** Tools put an edit back or remove a line or skill group that is only on this resume. Delete sits beside Duplicate, and delete toasts have Undo.
- **The Library holds every resume and sent copy** as cards, with search and grouping. An inspector shows where a resume came from, what differs from it and its sent copies.
- **Compare any number of resumes or sent copies** in a table, and step through the differences.
- **Career has profile cards, a timeline and the selected entry beside it,** with search.

### Changed
- **One sidebar replaces the tabs, the fold and the two sheets.** The page stays centred beside it.
- **The app has three places: Library, Editor and Career.** Career is what the app called the record. With two or more saved resumes, the app opens on the Library.
- **Undo, redo and Saved are one card at the top of the strip,** the same in every place. Fit and the page fill are at the top of Export.
- **The panel's width follows the window.**
- **Show and hide is one pill switch with one wording.**
- **An undo step is one change.** Quick ticks, switches and moves no longer merge.
- **The page moves flat in Tea,** and a zoomed page stays sharp.
- **Scrollbars match the theme.**

### Fixed
- **Esc during a drag of a sidebar row ends the drag.**
- **A block lifted while dragging no longer paints over the neighbouring page.**
- **Dragging a line in the Record list moves it on the page too.**
- **The "n v" tag on the headline and contact lines opens their versions.**
- **The drink switch's roll and the folded Tea tags move more smoothly.**

## 1.2.0 - 2026-10-14

### Changed
- **In Tea, a page you move lifts off the mat.** The resume, print and exports are unchanged. Coffee stays flat.
- **A page you move goes above the garden,** and the leaves and petals on it are cleared.
- **The page no longer slides off to the side when there is room.**
- **The zoom bar shows only over the white page.**
- **Fit and the page fill are in the Export view,** not on the page.
- **The folded Tea tags follow the pointer, on strings.** Coffee has none.
- **The macOS desktop app has no grey title bar.** Drag the window by the strip along the top.

### Fixed
- **No white bar between two pages** in Tea and dark Coffee.

## 1.1.0 - 2026-10-13

### Added
- **An experimental macOS desktop build.** Export > PDF saves a file without a print dialog. Private files are kept out of the app.
- **An experimental Linux Flatpak build,** untested on a real Linux system yet.
- **Link a folder in the desktop app.** It reconnects when you reopen the app.
- **A floating panel with five tabs:** Outline, Edit, Design, Export and Record. The page never moves when you change tab.
- **The Outline shows this resume in print order,** with ticks, grips and up and down buttons.
- **The zoom bar shows over the page.**
- **Re-ordering is visible.** Anything that can move has a grip and up and down buttons, and "custom" with Reset shows when the order differs.
- **Jobs can be put in a different order on one resume.** The page, Fit and the JSON Resume export follow. Agents' picks files take a job order and a bullet order too.
- **Folded Tea tags hang on a thread** and swing when brushed.

### Changed
- **E folds the panel, and the tabs stay** as cream tags.
- **Edit shows only the selection,** with every version in full and the differing words marked.
- **The header is one row.**
- **On narrow windows the page shrinks** so the panel keeps its width.
- **Nothing floats over the printed text.**
- **Quieter header and menus.**
- **The page stays in view while you write.**
- **Shorter tab labels** in German, French, Italian, Dutch, Polish, Portuguese and Hungarian.

### Fixed
- **Naming a checkpoint works in the desktop app.**
- **Leaving a bullet you have typed in asks before discarding,** in the desktop app.
- **Linking a folder that already holds the same files writes nothing,** so sync tools see no changes.
- **In the desktop app, Reconnect opens the folder dialog.**
- **A resume named with accents keeps its name,** however the accents were typed.
- **The highlighter prints clean in a PDF from a Mac's own print engine.**
- **A4 resumes no longer get a blank page after every page** from a Mac's own print engine.
- **Text copied from a PDF keeps "ff".** Four of the fourteen examples gain a line of wrapping and still fit.
- **One example resume that cannot be read no longer stops the app from starting.**

## 1.0.0 - 2026-10-13

### Added
- **Tea and Coffee looks for the app.** Pick one with a question in the corner, Shift+F or the logo. The resume prints the same in both.
- **Light, dark or system** in Settings, for both drinks.
- **Motion that shows what changed,** such as Fit's swaps and drops with an Undo chip, and a version's words sliding into place.
- **Reduce motion.** Everything is off under your system's setting, or with its own switch in Settings. The printed resume never changes.
- **A tea garden** of leaves, rain and small visitors appears in Tea while you rest. It stops when you work, and a Settings switch turns it off.
- **Both pages side by side on one canvas,** or one at a time in a narrow window, with panning and pinch zoom. Each page has a meter and an overflow line.
- **Edit on the page.** Click a bullet to open its job, click again to write the line where it is printed.
- **A start screen in the editor's layout,** with a picture of old resumes becoming one record.
- **A Record tab** shows the whole record, with every line ticked or not. Ticking a line changes the open resume beside it.
- **Ways into the record** from the job chip's "n of m on" and each section's count.
- **Tick any list item on or off,** such as a skill group, language or certificate, and the last one off takes the section off.
- **Print items in an order of your own** by dragging or with Alt+Up and Alt+Down. The order belongs to that resume.
- **One tagging system** for bullets, skills, languages and certificates, kept as a list of at most 12 tags you manage in the Job types panel.
- **AGENTS.md covers what you may ask a coding agent for beyond picking,** such as new wording as new versions with a source, or changing a saved resume in place.

### Changed
- **One screen replaces Career and Resume.** The page and the editor panel sit side by side, and the record is a checklist you tick to put lines on the resume.
- **A job's fields are in a Details fold, and every form saves as you go.** There are no Save buttons, and each change is one undo step.
- **The editor panel folds to a rail,** automatically or by choice, and is a drawer on narrow windows.
- **Edit with nothing selected is "This resume",** with the sections and a Highlight row. Choosing a job type or tag only highlights, and Select these... applies it in one undo.
- **The header is two rows,** with the file on top and Edit, Record, Design and Export below.
- **One meaning of save.** The header shows autosave and Save to file, and the snapshot is Mark as sent in Export.
- **Zoom controls and a meter for each page share one line.**
- **The switcher grows into a Resumes list** with search, views by job type, date or company, and Compare.
- **New resume asks for the job type and starting point first.**
- **Toasts never cover the page.**
- **Keys are on a "?" sheet,** shown once the first time you select something.
- **Try the example opens at once,** and starting from scratch happens in a quiet editor.
- **Esc goes up one level:** line, job, page, then everything away.
- **One filled button.** Fit is filled only when it would change something, and otherwise Export's PDF is.
- **Full screen is now F.**
- **Better contrast** in all four combinations of drink and theme, with a sharper page edge by default.

### Removed
- **The Career workspace** and its separate controls. The record's language is the open resume's.

### Fixed
- **A control keeps its focus** when the screen redraws, so keyboard ticking and zooming no longer jump you to the top.
- **Clicking a bullet opens the panel at its top.**
- **The shortcut sheet's keys** no longer run into their labels and show the right symbols on a Mac.
- **Panning past the page edge** no longer jitters.

## 0.9.1 - 2026-10-12

### Added
- **Save to file.** One button saves the record and every saved resume as one file, and opening it anywhere brings everything back. Ctrl+S or Cmd+S saves from any view.
- **Safer opening of a file.** The app warns if you would lose unsaved changes or open an older file, and offers Save them first, Merge or Replace.
- **A script packs a data folder into the one file and back,** so agents can work on a folder while you keep one file.

### Changed
- **Back up is now Save to file.**
- **Text edited outside BrewCV in the one file** is offered as versions, as in a record file.
- **A linked folder is never written over a file changed outside the app.** The header offers Compare or Overwrite.
- **Copies a sync tool leaves after a conflict** are skipped and named.

## 0.9.0 - 2026-10-11

### Added
- **Settings shows the app's version,** also offline.
- **Job types are bundles of tags.** One click selects every bullet with any of those tags, and one undo reverses it.
- **Archive a claim or a whole job.** Archived items are hidden and never switched on by a new resume, Focus or Fit. Saved resumes print them as before.
- **A guide to tags, job types and archiving.**
- **A coding agent can tailor a resume from a job ad without writing a bullet,** using two scripts to list claims and write a saved resume. Open the file in the app to add it.
- **The command-line tools read the one file** the app saves.

### Changed
- **The page appears at once, in its place,** instead of three empty boxes.
- **New facts are no longer tagged with their section's name.**
- **Exporting a PDF from the command line needs no packages,** only an installed Chrome, Chromium, Brave or Edge.
- **The command-line PDF export says how many pages the PDF has.**
- **The logo is on the start screen and in the header.**
- **A reload returns to the start screen if only the example is open.**
- **The app is now called BrewCV,** at a new address. Your saved data and backups carry over.
- **A new app icon:** a teacup drawn from the letters C and V.
- **The start screen shows one record turning into a resume,** with four steps you can jump to and replay.
- **Tailoring picks facts, not only wordings.** Tick a fact on or off, or change wording, region, photo and page count, with a preview on hover.
- **Language chips change the start screen on hover,** and a click keeps the language.
- **The start card is quieter,** with the Yours to keep row as plain text.
- **The start screen fits without scrolling** on a laptop, and stacks on a tablet or phone.

### Fixed
- **It starts offline again.**
- **Fit never swaps a version for a draft or an archive copy.**
- **The keyword-gap report no longer lists "join" and "team"** as missing words.

## 0.8.0 - 2026-10-09

### Added
- **An introduction on the first start,** on a page of its own with a four-step walkthrough, a Why JSON? fold-out, the start choices and a Yours to keep banner. Its language chips switch the app, and the text is in all ten languages.
- **References.** A References group in Skills & credentials prints in its own section, off until you turn it on.
- **More JSON Resume fields in Career,** such as a job's website and a skill's level. They are not printed but appear in the JSON Resume export.
- **Delete a claim** with the bin beside it, from the record and every resume. Ctrl+Z brings it back.
- **Version numbers** that keep installed copies up to date on each deploy.

### Changed
- **In Career, the interface follows Career's language.**
- **The README is written for people using the app,** and developer details moved to a separate document.
- **The grade is `score`, JSON Resume's name for it,** and older records are renamed when opened.
- **A JSON Resume opened in the app comes back out with every field it had.**
- **The printed resume's JSON Resume keeps all standard fields.**
- **The iPhone and iPad home-screen icon works.**
- **No real name appears in the repo.**
- **A private-data guard no longer refuses a two-letter country code.**

### Removed
- **The old `workbench.html` redirect.**
- **One-off scripts and measurements for the original documents.**

### Fixed
- **The JSON Resume export wrote a degree's grade as `courses`.**
- **The name is written per language** in Career.
- **The language menu is as wide as its list.**
- **A failed draw no longer breaks the whole window.**
- **A saved session that can't be drawn starts over at the welcome card,** after keeping a checkpoint.
- **On localhost the app no longer shows an out-of-date example.**
- **The deploy workflow parses.**

## 0.7.4 - 2026-10-06

**Checks for one way of editing.** Internal checks only.

## 0.7.3 - 2026-10-06

**What differs is only what tailors.**

- **Career's list is flat:** every version is an equal row. A version written there is not picked by the open resume.
- **Arrow keys walk the claims and versions in Career,** Enter edits and Esc goes up one level.

## 0.7.2 - 2026-10-06

**Career opens the Resume's claim panel.** Both use the same version list, editor and write-in box.

## 0.7.1 - 2026-10-06

**Shared parts.** Career and Resume open the same panel for a claim. The Resume looks the same.

## 0.6.10 - 2026-10-06

**Scrollbars.** Thin, quiet scrollbars on every scrolling panel.

## 0.6.9 - 2026-10-06

**Scrolled pages.** A longer resume scrolls, and the footer shows how full the page in view is.

## 0.6.8 - 2026-10-06

**Kinds of your own.** Up to six custom kinds of entry, such as volunteering or talks, each with its own name, colour, icon and resume section.

## 0.6.7 - 2026-10-06

**Projects.** Projects print like jobs, with bullets in several versions chosen per resume.

## 0.6.6 - 2026-10-06

**Career, rebuilt.**

- **Three steps:** About you, Timeline, Skills and credentials, then on to tailoring a resume. Work and education sit side by side, and you can add any part of the record.
- **The resume shrinks to a thumbnail** beside Career. Every add, edit and delete is one undo step.

## 0.6.5 - 2026-10-06

**Examples in every language.** Fourteen invented example resumes, at least one per language. The German to Czech ones are machine-written and need a native review.

## 0.6.4 - 2026-10-06

**Choosing languages.**

- **A language step at first start-up,** and a list of the languages you use that limits every language menu.
- **Settings:** whether the app's language follows the open resume, and how longer resumes are paged.

## 0.6.3 - 2026-10-06

**Nine more interface languages:** German, French, Spanish, Italian, Portuguese, Dutch, Polish, Czech and Hungarian. All are machine-written and marked as needing a native review.

## 0.6.2 - 2026-10-06

**Ten languages for resumes.** English plus nine more, with each language's own headings, month names and paper size. English resumes are unchanged.

## 0.6.1 - 2026-10-06

**The interface catalogue.** Every word the app shows now comes from one catalogue per language, so the app can be translated.

## 0.5.13 - 2026-10-06

**Phone, accessibility and offline.**

- **A phone layout:** view a resume and pick versions from a bottom sheet. Editing stays on larger screens.
- **Accessibility pass** on every main view, and the app works offline.
- **Fuller example resumes,** and a rewritten README.
- **The old picker is removed.**

## 0.5.12 - 2026-10-06

**Onboarding and Career.**

- **A welcome card on first visit,** with a guided setup, or open a file, or try an example.
- **The Career workspace:** the record as a timeline, with every claim and its versions.

## 0.5.11 - 2026-10-06

**Design and theme tokens.**

- **Design view:** page count, Letter or A4, four templates and an accent colour.
- **The photo is cropped to a standard size,** with a choice of shape.
- **Themes can be read and written as design tokens.**
- **The gap beside the photo on A4 is gone.**

## 0.5.10 - 2026-10-06

**Export.** Pre-flight checks, then PDF, a self-contained HTML page, plain text for applicant-tracking systems, JSON Resume and a backup.

## 0.5.9 - 2026-10-06

**Import, merge, history.**

- **One way to import:** open a file, drop it anywhere or paste JSON. JSON Resume files import without losing sections the app doesn't draw.
- **A merge preview** before anything is added.
- **History:** checkpoints you can restore, download or compare with a file.

## 0.5.8 - 2026-10-06

**Languages.** An English or Hungarian switch per resume. Missing texts print in English, outlined, to write in place.

## 0.5.7 - 2026-10-06

**Tags and focus.** Tag a version, and fade or star the bullets that match a job type or tag.

## 0.5.6 - 2026-10-06

**Saved resumes.** Save a resume with company, role and tags, then open, reuse, compare or delete it. A saved resume keeps its words, and newer wording is offered on open.

## 0.5.5 - 2026-10-06

**The Edit view.** The Workbench has an editor for each bullet's versions. Bullets can be switched on and off and kept, and sections reordered by dragging.

## 0.5.4 - 2026-10-06

**The shell.** The page sits beside a column of cards. Click anything on it to select it, with undo, redo, Fit and autosave.

## 0.5.3 - 2026-10-06

**Renderer additions.** Resumes paginate into one, two or as many pages as needed, with per-resume section labels and a photo switch.

## 0.5.2 - 2026-10-06

**Store and persistence.** 200 undo steps, browser autosave, an optional linked folder, backup and restore.

## 0.5.1 - 2026-10-06

**A new file format.** One career record holds every version and language, and saved resumes are separate files. A fictional example career replaces the old one.

## 0.4.0 - 2026-10-05

**The picker and Fit.** Fit chooses among existing wordings and drops whole bullets to fill each page to 88 to 96 percent. It never rewrites text.

## 0.3.0 - 2026-09-15

**The renderer.** Resumes are now drawn from a library of wordings and a saved resume. The result is identical to the hand-written one-pager.

## 0.2.2 - 2026-09-15

**Earlier resumes and languages.** Wordings from earlier submitted resumes were added, and each wording has a language.

## 0.2.1 - 2026-09-15

**The fact library.** The content became a library of facts, each with tagged wordings.

## 0.1.0 - 2026-09-15

**The documents.** A US Letter one-pager and a European A4 CV, hand-written in HTML. It runs as an offline site with self-hosted fonts.
